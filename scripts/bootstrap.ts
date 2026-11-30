import { $ } from 'bun'

const { blamfshop } = (await Bun.file('cdk.json').json()).context
const { account } = blamfshop
const callerAccount = (await $`aws sts get-caller-identity --query Account --output text`.text()).trim()
if (callerAccount !== account) throw new Error(`Bootstrap requires AWS account ${account}, got ${callerAccount}`)

await $`aws cloudformation deploy --stack-name BlamfshopIam --template-file infra/bootstrap-iam.yaml --capabilities CAPABILITY_NAMED_IAM --region ${blamfshop.appRegion} --parameter-overrides HostedZoneId=${blamfshop.hostedZoneId} AppRegion=${blamfshop.appRegion}`

// A separate toolkit stack and qualifier, so the account's default CDKToolkit and its admin execution role stay untouched.
for (const region of [blamfshop.appRegion, 'us-east-1']) {
  await $`bun run cdk bootstrap aws://${account}/${region} --qualifier blamfshop --toolkit-stack-name BlamfshopToolkit --cloudformation-execution-policies arn:aws:iam::${account}:policy/blamfshop-cfn-exec`
}
