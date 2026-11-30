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

Two CDK stacks target `oplane-workshop-disposable` (`705229899662`). Settings (account, domain, hosted zone, allowed countries, budget) live in `cdk.json` under `blamfshop`. The hostname is `blamfshop.labs.oplane.io`; use `AWS_PROFILE=ws` for this account.

- `BlamfshopEdge` (us-east-1, long-lived): certificate, WAF, CloudFront, DNS alias, $200 budget.
- `BlamfshopApp` (eu-north-1, disposable): Web Function with an `IamAuth` endpoint behind CloudFront OAC, DynamoDB table, runtime role.

```sh
AWS_PROFILE=ws bun run bootstrap   # once per account: guard-rail policies + a separate CDK toolkit (qualifier blamfshop)
AWS_PROFILE=ws bun run deploy      # build, package for linux-arm64, deploy App, then Edge with the new endpoint domain
APP_ENV=production AWS_PROFILE=ws bun run reset --confirm blamfshop   # wipe and reseed the deployed table
```

`reset` wipes the table and restores the workshop data. Outside `APP_ENV=local`, it reads passwords from the ignored `.env.workshop` file. Missing or empty passwords are generated as 16 alphanumeric characters and saved there before the wipe. Existing passwords are preserved across resets. You can override them with `SEED_PASSWORDS`, a JSON object keyed by `slumpa`, `wonkhem`, `fotterhus`, and `backoffice`; the supplied passwords are saved in the same file. Malformed JSON or passwords outside 8 to 128 characters stop the reset before anything is deleted. Passwords are never printed or committed. Open `.env.workshop` locally to read them and hand each participant only their merchant credentials.

Every `deploy` creates a new revision with a fresh `SESSION_SECRET`, which signs everyone out. Don't redeploy during a live session unless that's acceptable.

`bootstrap` replaces CloudFormation's `AdministratorAccess` with `infra/bootstrap-iam.yaml`. Every role the stacks create must carry the `blamfshop-boundary` permissions boundary.

To recover a broken app, run `AWS_PROFILE=ws bun run cdk destroy BlamfshopApp`, then `AWS_PROFILE=ws bun run deploy` and `reset`. The edge stack only updates its origin.

- `/` public marketplace, `/shops/:tenantId` per merchant
- `/signup` mock merchant onboarding with plan and card. Any 12–19 digit card number with a future `MM/YY` expiry and 3–4 digit CVC passes; only brand and last four digits are stored. Creates the tenant, account and billing record in one transaction and logs in.
- `/login` merchant login. Seeded accounts: `slumpa`, `wonkhem`, `fotterhus`, `backoffice`. With `APP_ENV=local` (`bun run reset:local`, tests) all of them use password `abc123`; on a deployed table the passwords are saved in `.env.workshop`.
- `/merchant` a merchant's own console: orders, products, integration API keys. The tenant comes from the session; no route takes a tenant ID.
- `/backoffice` all merchants; `/backoffice/tenants/:tenantId` operates any one of them. Backoffice role only.
- `/api/v1` third-party API, `Authorization: Bearer blf_...`. The tenant comes from the key, never from the request.
  - `GET /me`
  - `GET /products`, `GET /products/:id` (`products:read`)
  - `PATCH /products/:id` `{"stock": n}` (`products:write`)
  - `GET /orders`, `GET /orders/:id` (`orders:read`, contains buyer PII)

Plans on the landing and signup pages are presentation only. The chosen plan is stored with the billing record and shown in the merchant console, but nothing is gated or limited by it.

The Blomp chat assistant authorizes against the real session, not the conversation. Anonymous visitors get the public product catalog only. For order data, merchants and backoffice are checked inside the tool callbacks: a merchant sees only their own tenant's orders, backoffice sees any. What the client writes in the conversation never grants permission.

Each tenant has its own image library: the seeded images of its own products plus its uploads. Uploads accept JPEG, PNG or WebP up to 5 MB and at least 200×200 px. They are re-encoded to an 800×800 WebP without metadata, stored in DynamoDB under the tenant, and served publicly at `/images/:tenantId/:uuid.webp`.

Seeded product images are cut from the sprite sheets in `assets/` with `bun run crop-assets`.
