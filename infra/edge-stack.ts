import { CfnOutput, Duration, Stack, type StackProps } from 'aws-cdk-lib'
import * as acm from 'aws-cdk-lib/aws-certificatemanager'
import * as budgets from 'aws-cdk-lib/aws-budgets'
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront'
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins'
import * as route53 from 'aws-cdk-lib/aws-route53'
import * as targets from 'aws-cdk-lib/aws-route53-targets'
import * as s3 from 'aws-cdk-lib/aws-s3'
import * as wafv2 from 'aws-cdk-lib/aws-wafv2'
import type { Construct } from 'constructs'
import type { Config } from './app.ts'

const visibility = (metricName: string) => ({ metricName, cloudWatchMetricsEnabled: true, sampledRequestsEnabled: true })

const rateLimit = (name: string, priority: number, limit: number, path?: string): wafv2.CfnWebACL.RuleProperty => ({
  name,
  priority,
  action: { block: {} },
  statement: {
    rateBasedStatement: {
      limit,
      evaluationWindowSec: 300,
      aggregateKeyType: 'IP',
      scopeDownStatement: path === undefined ? undefined : {
        byteMatchStatement: { fieldToMatch: { uriPath: {} }, positionalConstraint: 'STARTS_WITH', searchString: path, textTransformations: [{ priority: 0, type: 'NONE' }] },
      },
    },
  },
  visibilityConfig: visibility(name),
})

export class EdgeStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps & { config: Config; originDomain: string; imagesBucket: string }) {
    super(scope, id, props)
    const { config } = props

    const zone = route53.HostedZone.fromHostedZoneAttributes(this, 'Zone', { hostedZoneId: config.hostedZoneId, zoneName: config.domainName })
    const certificate = new acm.Certificate(this, 'Certificate', {
      domainName: config.domainName,
      validation: acm.CertificateValidation.fromDns(zone),
    })

    const waf = new wafv2.CfnWebACL(this, 'Waf', {
      name: 'blamfshop',
      scope: 'CLOUDFRONT',
      defaultAction: { allow: {} },
      visibilityConfig: visibility('blamfshop'),
      rules: [
        {
          name: 'geo-allowlist',
          priority: 0,
          action: { block: {} },
          statement: { notStatement: { statement: { geoMatchStatement: { countryCodes: config.allowedCountries } } } },
          visibilityConfig: visibility('geo-allowlist'),
        },
        {
          name: 'ip-reputation',
          priority: 1,
          overrideAction: { none: {} },
          statement: { managedRuleGroupStatement: { vendorName: 'AWS', name: 'AWSManagedRulesAmazonIpReputationList' } },
          visibilityConfig: visibility('ip-reputation'),
        },
        // Per IP, but a conference room often shares one public IP, so these act as room-wide limits.
        rateLimit('rate-all', 2, 1000),
        rateLimit('rate-chat', 3, 60, '/api/chat'),
      ],
    })

    const origin = new origins.HttpOrigin(props.originDomain, {
      protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY,
      originSslProtocols: [cloudfront.OriginSslPolicy.TLS_V1_2],
      originAccessControlId: new cloudfront.FunctionUrlOriginAccessControl(this, 'Oac', { signing: cloudfront.Signing.SIGV4_ALWAYS_AMZ_AUTH }).originAccessControlId,
      readTimeout: Duration.seconds(60),
    })
    const cached = (cachePolicy: cloudfront.ICachePolicy): cloudfront.BehaviorOptions => ({
      origin,
      viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      cachePolicy,
      originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
    })

    const bucket = s3.Bucket.fromBucketAttributes(this, 'Images', { bucketName: props.imagesBucket, region: config.appRegion })
    const imageHeaders = new cloudfront.ResponseHeadersPolicy(this, 'ImageHeaders', {
      responseHeadersPolicyName: 'blamfshop-images',
      securityHeadersBehavior: {
        contentSecurityPolicy: { contentSecurityPolicy: "default-src 'none'", override: true },
        contentTypeOptions: { override: true },
      },
      customHeadersBehavior: { customHeaders: [{ header: 'Cross-Origin-Resource-Policy', value: 'cross-origin', override: true }] },
    })
    const image: cloudfront.BehaviorOptions = {
      origin: origins.S3BucketOrigin.withOriginAccessControl(bucket),
      viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
      responseHeadersPolicy: imageHeaders,
    }

    const distribution = new cloudfront.Distribution(this, 'Distribution', {
      comment: 'blamfshop',
      domainNames: [config.domainName],
      certificate,
      webAclId: waf.attrArn,
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
      defaultBehavior: {
        origin,
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
        cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
        // Lambda routes on Host, so the origin request must carry the endpoint domain, not the viewer's.
        originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
      },
      additionalBehaviors: {
        '/fonts/*': cached(cloudfront.CachePolicy.CACHING_OPTIMIZED),
        '/products/*': image,
        '/images/*': image,
      },
    })

    const target = route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(distribution))
    new route53.ARecord(this, 'Alias', { zone, target })
    new route53.AaaaRecord(this, 'AliasV6', { zone, target })

    new budgets.CfnBudget(this, 'Budget', {
      budget: { budgetName: 'blamfshop', budgetType: 'COST', timeUnit: 'MONTHLY', budgetLimit: { amount: config.budgetUsd, unit: 'USD' } },
      notificationsWithSubscribers: [
        ...[50, 80, 100].map((threshold) => ({ threshold, notificationType: 'ACTUAL' })),
        { threshold: 100, notificationType: 'FORECASTED' },
      ].map((n) => ({
        notification: { ...n, comparisonOperator: 'GREATER_THAN', thresholdType: 'PERCENTAGE' },
        subscribers: [{ subscriptionType: 'EMAIL', address: config.budgetEmail }],
      })),
    })

    new CfnOutput(this, 'Url', { value: `https://${config.domainName}` })
    new CfnOutput(this, 'DistributionDomain', { value: distribution.distributionDomainName })
  }
}
