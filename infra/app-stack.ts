import { randomBytes } from 'node:crypto'
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib'
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch'
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb'
import * as iam from 'aws-cdk-lib/aws-iam'
import * as lambda from 'aws-cdk-lib/aws-lambda'
import * as logs from 'aws-cdk-lib/aws-logs'
import * as s3 from 'aws-cdk-lib/aws-s3'
import { Asset } from 'aws-cdk-lib/aws-s3-assets'
import type { Construct } from 'constructs'
import type { Config } from './app.ts'

const CHAT_PROFILE = 'eu.anthropic.claude-haiku-4-5-20251001-v1:0'
const CHAT_MODEL = 'anthropic.claude-haiku-4-5-20251001-v1:0'
const ENDPOINT = 'web'

export class AppStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps & { config: Config }) {
    super(scope, id, props)

    const table = new dynamodb.Table(this, 'Table', {
      tableName: 'blamfshop',
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING },
      timeToLiveAttribute: 'expiresAt',
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      maxReadRequestUnits: 2000,
      maxWriteRequestUnits: 1000,
      removalPolicy: RemovalPolicy.DESTROY,
    })
    table.addGlobalSecondaryIndex({
      indexName: 'byHash',
      partitionKey: { name: 'hash', type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.KEYS_ONLY,
    })

    const images = new s3.Bucket(this, 'Images', {
      bucketName: `blamfshop-images-${this.account}-${this.region}`,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
    })
    images.addToResourcePolicy(
      new iam.PolicyStatement({
        principals: [new iam.ServicePrincipal('cloudfront.amazonaws.com')],
        actions: ['s3:GetObject'],
        resources: [images.arnForObjects('*')],
        conditions: { StringEquals: { 'AWS:SourceAccount': this.account } },
      }),
    )

    // Environments write to the regional .local group; Lambda copies its events into the home group.
    const logGroupProps = { retention: logs.RetentionDays.ONE_WEEK, removalPolicy: RemovalPolicy.DESTROY }
    const logGroup = new logs.LogGroup(this, 'Logs', { logGroupName: '/blamfshop/web', ...logGroupProps })
    const localLogGroup = new logs.LogGroup(this, 'LocalLogs', { logGroupName: '/blamfshop/web.local', ...logGroupProps })

    const dashboard = new cloudwatch.Dashboard(this, 'ChatDashboard', { dashboardName: 'blamfshop-blomp' })
    dashboard.addWidgets(new cloudwatch.LogQueryWidget({
      title: 'Blömp calls and tokens per minute',
      logGroupNames: [logGroup.logGroupName],
      view: cloudwatch.LogQueryVisualizationType.TABLE,
      queryLines: [
        'fields @timestamp, chatEvent, totalTokens',
        'filter ispresent(chatEvent)',
        'stats count(*) as events, sum(totalTokens) as tokens by bin(1m) as minute, chatEvent',
        'sort minute desc',
      ],
      width: 24,
    }))
    dashboard.addWidgets(new cloudwatch.GraphWidget({
      title: 'Chat WAF blocks per minute',
      left: [new cloudwatch.Metric({ namespace: 'AWS/WAFV2', metricName: 'BlockedRequests', dimensionsMap: { WebACL: 'blamfshop', Rule: 'rate-chat', Region: 'Global' }, region: 'us-east-1', statistic: 'Sum', period: Duration.minutes(1) })],
      width: 24,
    }))

    const profileArn = `arn:aws:bedrock:${this.region}:${this.account}:inference-profile/${CHAT_PROFILE}`
    const role = new iam.Role(this, 'Runtime', {
      roleName: 'blamfshop-runtime',
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      inlinePolicies: {
        runtime: new iam.PolicyDocument({
          statements: [
            new iam.PolicyStatement({
              actions: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem', 'dynamodb:Query', 'dynamodb:ConditionCheckItem'],
              resources: [table.tableArn, `${table.tableArn}/index/*`],
            }),
            new iam.PolicyStatement({
              actions: ['s3:GetObject', 's3:PutObject'],
              resources: [images.arnForObjects('images/*')],
            }),
            new iam.PolicyStatement({
              actions: ['bedrock:InvokeModel', 'bedrock:InvokeModelWithResponseStream'],
              resources: [profileArn],
            }),
            new iam.PolicyStatement({
              actions: ['bedrock:InvokeModel', 'bedrock:InvokeModelWithResponseStream'],
              resources: [`arn:aws:bedrock:eu-*::foundation-model/${CHAT_MODEL}`],
              conditions: { StringEquals: { 'bedrock:InferenceProfileArn': profileArn } },
            }),
            new iam.PolicyStatement({
              actions: ['logs:CreateLogStream', 'logs:PutLogEvents'],
              resources: [logGroup.logGroupArn, localLogGroup.logGroupArn],
            }),
          ],
        }),
      },
    })

    const code = new Asset(this, 'Code', { path: 'build/web' })
    const fn = new lambda.CfnWebFunction(this, 'Function', { functionName: 'blamfshop' })

    const revision = new lambda.CfnWebFunctionRevision(this, 'Revision', {
      functionName: fn.ref,
      buildConfig: {
        runtimeConfig: { runtime: 'nodejs24.x' },
        codeConfig: { s3Object: { bucket: code.s3BucketName, key: code.s3ObjectKey } },
      },
      serviceConfig: {
        executionRoleArn: role.roleArn,
        timeoutSeconds: 60,
        environmentVariables: {
          TABLE_NAME: table.tableName,
          BUCKET_NAME: images.bucketName,
          CHAT_MODEL_ID: CHAT_PROFILE,
          // A new secret per deploy logs everyone out, which is acceptable for a workshop.
          SESSION_SECRET: randomBytes(32).toString('base64url'),
        },
        telemetryConfig: { loggingConfig: { logGroup: logGroup.logGroupName } },
      },
    })

    const endpoint = new lambda.CfnWebFunctionEndpoint(this, 'Endpoint', {
      functionName: fn.ref,
      endpointName: ENDPOINT,
      endpointType: 'HomeRegion',
      // IamAuth plus CloudFront OAC: the Lambda domain rejects unsigned requests, so WAF cannot be bypassed.
      authType: 'IamAuth',
      revisionWeights: [{ revisionId: revision.attrRevisionId, weight: 100 }],
      scalingConfig: { maxEnvironments: 10 },
      throttleConfig: { rateLimit: 100 },
    })

    // Any distribution in this dedicated account, so the app stack never needs the edge stack's distribution ID.
    new lambda.CfnResourcePolicy(this, 'CloudFrontAccess', {
      resourceArn: fn.attrFunctionArn,
      policyDocument: {
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Principal: { Service: 'cloudfront.amazonaws.com' },
            Action: 'lambda:InvokeWebFunctionEndpoint',
            Resource: `${fn.attrFunctionArn}/endpoint/${ENDPOINT}`,
            Condition: { ArnLike: { 'AWS:SourceArn': `arn:aws:cloudfront::${this.account}:distribution/*` } },
          },
        ],
      },
    })

    new CfnOutput(this, 'EndpointDomain', { value: endpoint.attrDomainName })
    new CfnOutput(this, 'TableName', { value: table.tableName })
    new CfnOutput(this, 'ImagesBucket', { value: images.bucketName })
  }
}
