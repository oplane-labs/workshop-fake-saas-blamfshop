Blämfshöp is a mock-SaaS intended to be used for demonstration purposes during an Oplane workshop, "pentesting with Oplane": https://www.oplane.com/docs
The purpose is labs and workshops. It should be considered as such; don't over-engineer, focus on the familiar, don't address edge-cases unless explicitly instructed to, simple verification is more important than large test-coverage.

# Recovery
Blämfshöp is only for workshops and education. It is a disposable, known-exploitable app used at Black Hat events, where sudden breakage is expected. It holds no data worth preserving. Prioritize fast wipe-and-reseed or redeploy recovery over data preservation and production hardening. Keep workshop passwords in the ignored `.env.workshop` file, never in commits.

# AWS operations
Use `AWS_PROFILE=ws` for this checkout's deployment. Verify the caller account matches `cdk.json` before AWS mutations; the config is the source of truth for the target account, domain, hosted zone and region.

The `labs.oplane.io` master zone lives in `dev`. Do not modify the master zone or its delegation records. DNS changes must target only the hosted zone configured in `cdk.json`.

Bootstrap uses a separate CDK toolkit with qualifier `blamfshop` and the execution policy in `infra/bootstrap-iam.yaml`. Keep the `blamfshop-boundary` permissions boundary on app-created roles. Leave unrelated toolkit stacks and roles alone.

# Oplane MCP
Use `blackhat26` organization. Connected workspace is https://gravity.oplane.io/org/blackhat26/workspaces/2
Github URL: https://github.com/oplane-labs/workshop-fake-saas-blamfshop

Do not use comments unless there's a VERY STRONG REASON to. For the strong exceptions where comments are needed, only describe "why", never "what.
