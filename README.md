# Blämfshöp

Mock multi-tenant furniture marketplace. It exists as the target for a fictional third-party integration, so Oplane can threat-model that integration. Hono + JSX, built with Vite, deployed to AWS Lambda Web Functions.

```sh
bun install
bun run db            # DynamoDB Local in Docker, in-memory
bun run reset:local   # back to the original state: recreate local table, load src/seed-data.ts
bun run dev           # http://localhost:5173
bun run test          # needs bun run db
bun run build         # dist/ is the Lambda zip root
```

## Deploy

Two CDK stacks. Settings (domain, hosted zone, allowed countries, budget) live in `cdk.json` under `blamfshop`.

- `BlamfshopEdge` (us-east-1, long-lived): certificate, WAF, CloudFront, DNS alias, $200 budget.
- `BlamfshopApp` (eu-north-1, disposable): Web Function with an `IamAuth` endpoint behind CloudFront OAC, DynamoDB table, runtime role.

```sh
AWS_PROFILE=dev bun run bootstrap   # once per account: guard-rail policies + a separate CDK toolkit (qualifier blamfshop)
AWS_PROFILE=dev bun run deploy      # build, package for linux-arm64, deploy App, then Edge with the new endpoint domain
AWS_PROFILE=dev bun run reset --confirm blamfshop   # wipe and reseed the deployed table
```

Every `deploy` creates a new revision with a fresh `SESSION_SECRET`, which signs everyone out. Don't redeploy during a live session unless that's acceptable.

`bootstrap` replaces CloudFormation's `AdministratorAccess` with `infra/bootstrap-iam.yaml`. Every role the stacks create must carry the `blamfshop-boundary` permissions boundary.

To recover a broken app, run `bun run cdk destroy BlamfshopApp`, then `bun run deploy` and `reset`. The edge stack only updates its origin.

- `/` public marketplace, `/shops/:tenantId` per merchant
- `/signup` mock merchant onboarding with plan and card. Any 12–19 digit card number with a future `MM/YY` expiry and 3–4 digit CVC passes; only brand and last four digits are stored. Creates the tenant, account and billing record in one transaction and logs in.
- `/login` merchant login. Demo accounts: `slumpa`, `wonkhem`, `fotterhus`, `backoffice`, all with password `abc123`.
- `/merchant` a merchant's own console: orders, products, integration API keys. The tenant comes from the session; no route takes a tenant ID.
- `/backoffice` all merchants; `/backoffice/tenants/:tenantId` operates any one of them. Backoffice role only.
- `/api/v1` third-party API, `Authorization: Bearer blf_...`. The tenant comes from the key, never from the request.
  - `GET /me`
  - `GET /products`, `GET /products/:id` (`products:read`)
  - `PATCH /products/:id` `{"stock": n}` (`products:write`)
  - `GET /orders`, `GET /orders/:id` (`orders:read`, contains buyer PII)

Each tenant has its own image library: the seeded images of its own products plus its uploads. Uploads accept JPEG, PNG or WebP up to 5 MB and at least 200×200 px. They are re-encoded to an 800×800 WebP without metadata, stored in DynamoDB under the tenant, and served publicly at `/images/:tenantId/:uuid.webp`.

Seeded product images are cut from the sprite sheets in `assets/` with `bun run crop-assets`.
