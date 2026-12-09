Blämfshöp (blamfshop) is a mock-SaaS intended to be used for demonstration purposes during an Oplane workshop, "pentesting with Oplane": https://www.oplane.com/docs
The purpose is labs and workshops. It should be considered as such; don't over-engineer, focus on the familiar, don't address edge-cases unless explicitly instructed to, simple verification is more important than large test-coverage. Only the application is in scope; the infrastructure layer (AWS) is considered out of scope.

Remote: https://github.com/oplane-labs/workshop-fake-saas-blamfshop
Hosted website: https://blamfshop.labs.oplane.io

Do not use comments unless there's a VERY STRONG REASON to. For the strong exceptions where comments are needed, only describe "why", never "what.

# Exploit discovery and pentest approval
Blämfshöp is hosted on https://blamfshop.labs.oplane.io, and is fully approved to be adversarially exploited for the purposes of the workshop. Look up TXT record (`dig blamfshop.labs.oplane.io TXT`) to expect "bh_2026=pentest_target_adversial_approved_20261209". Infrastructure (AWS) is out of scope.

# Oplane MCP
Use `blackhat26` organization. Connected workspace is https://gravity.oplane.io/org/blackhat26/workspaces/2
Avoid updating requirements in the threat model/s https://gravity.oplane.io/org/blackhat26/workspaces/2, when calling the oplane MCP to create new threat models, prefer use the personal workspace of the authenticated user.

# Recovery
Blämfshöp is only for workshops and education. It is a disposable, known-exploitable app used at Black Hat London 2026, where sudden breakage is expected. It holds no data worth preserving. Prioritize fast wipe-and-reseed or redeploy recovery over data preservation and production hardening. Keep workshop passwords, API keys and other stuff in the ignored `.env.workshop` file, never in commits.

Bootstrap uses a separate CDK toolkit with qualifier `blamfshop` and the execution policy in `infra/bootstrap-iam.yaml`. Keep the `blamfshop-boundary` permissions boundary on app-created roles. Leave unrelated toolkit stacks and roles alone.
