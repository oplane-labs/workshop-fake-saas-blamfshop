import { App, DefaultStackSynthesizer } from 'aws-cdk-lib'
import { AppStack } from './app-stack.ts'
import { EdgeStack } from './edge-stack.ts'

export type Config = {
  account: string
  domainName: string
  hostedZoneId: string
  appRegion: string
  allowedCountries: string[]
  budgetEmail: string
  budgetUsd: number
}

const app = new App()
const config: Config = app.node.getContext('blamfshop')
const account = config.account

new AppStack(app, 'BlamfshopApp', {
  env: { account, region: config.appRegion },
  config,
  // The revision zip must sit in a bucket whose policy lets the Lambda service read it; see infra/bootstrap-iam.yaml.
  synthesizer: new DefaultStackSynthesizer({ fileAssetsBucketName: 'blamfshop-code-${AWS::AccountId}-${AWS::Region}' }),
})

// The edge stack lives in us-east-1 and outlives the app stack, so it takes the endpoint domain as input instead of a cross-region reference.
const originDomain = app.node.tryGetContext('originDomain')
const imagesBucket = app.node.tryGetContext('imagesBucket')
if (originDomain && imagesBucket) new EdgeStack(app, 'BlamfshopEdge', { env: { account, region: 'us-east-1' }, config, originDomain, imagesBucket })
