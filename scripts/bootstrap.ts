import { $ } from 'bun'

const { blamforg } = (await Bun.file('cdk.json').json()).context
const account = (await $`aws sts get-caller-identity --query Account --output text`.text()).trim()

await $`aws cloudformation deploy --stack-name BlamforgIam --template-file infra/bootstrap-iam.yaml --capabilities CAPABILITY_NAMED_IAM --region ${blamforg.appRegion} --parameter-overrides HostedZoneId=${blamforg.hostedZoneId} AppRegion=${blamforg.appRegion}`

// A separate toolkit stack and qualifier, so the account's default CDKToolkit and its admin execution role stay untouched.
for (const region of [blamforg.appRegion, 'us-east-1']) {
  await $`bun run cdk bootstrap aws://${account}/${region} --qualifier blamforg --toolkit-stack-name BlamforgToolkit --cloudformation-execution-policies arn:aws:iam::${account}:policy/blamforg-cfn-exec`
}
