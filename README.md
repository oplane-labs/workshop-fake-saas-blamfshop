# Blämfshöp

A mock multi-tenant furniture marketplace for Oplane pentesting workshops. It is disposable and intended to be broken and reset.

## Architecture

```mermaid
flowchart LR
    Client["Browser / API client"] --> Edge["CloudFront + WAF"]
    Edge -->|Signed HTTPS| App["Lambda Web Function · Hono"]
    App --> DB[(DynamoDB)]
    App --> AI["Amazon Bedrock · support chat"]
```

CDK separates two stacks:

- `BlamfshopEdge`: DNS, certificate, CloudFront, WAF and budget.
- `BlamfshopApp`: Web Function, DynamoDB and runtime role.

CloudFront signs origin requests with OAC. The origin rejects unsigned requests, so public traffic must pass through WAF.

## Local development

Requires Bun and Docker.

```sh
bun install
bun run dev
```

`bun run dev` starts DynamoDB Local, loads the seed data and serves http://localhost:5173. Ctrl+C stops the app and the database. The database is in-memory, so every start begins from fresh seed data.

Tests need the database without the app: run `bun run db`, then `bun run test`.

## Deployment

Use AWS credentials for the account configured in `cdk.json`. Review its account, DNS, region, WAF and budget settings before deploying.

Bootstrap once per account, then deploy:

```sh
bun run bootstrap
bun run deploy
```

Deployment builds and packages the app, deploys it first, then updates the edge origin. **Redeploying signs everyone out.** Check `/health` after deployment.

## Reset and recovery

To wipe the deployed table and restore the workshop data:

```sh
bun run reset --confirm blamfshop
```

The seed data lives in `src/seed-data.ts`. Seeded merchants are `slumpa`, `wonkhem` and `fotterhus`; `backoffice` operates all merchants.

Deployed passwords are saved in the ignored `.env.workshop` file. Reset preserves existing passwords and generates 16-character alphanumeric passwords for missing values. Open the file locally to read them; never commit it. Local accounts all use `abc123`.

If a data reset is not enough, recreate the app stack while keeping the edge:

```sh
bun run cdk destroy BlamfshopApp
bun run deploy
bun run reset --confirm blamfshop
```

## Web interface

- `/` and `/shops/:tenantId`: public marketplace and merchant storefronts.
- `/cart` and `/checkout`: anonymous shopping cart and mock checkout. The cart lives in a cookie. One order can span several merchants; each merchant gets its own copy of the order with only its items. The flat €99 shipping fee goes to Blämfshöp and is not part of any merchant total. Checkout takes a discount code; the standing welcome code is `BLF-WELCOME10`. Confirmation emails are only logged.
- `/signup` and `/login`: mock onboarding and sign-in. Do not use real payment details.
- `/merchant`: own products, orders and API keys.
- `/backoffice`: merchant administration.

Plans are cosmetic; they do not restrict features. Support chat uses the current login session.

## API

Create an API key in the merchant console. All integration endpoints use the `/api/v1` prefix and require `Authorization: Bearer blf_...`. The key determines the tenant.

| Method | Path                         | Required scope   |
| ------ | ---------------------------- | ---------------- |
| GET    | `/me`                        | None             |
| GET    | `/products`, `/products/:id` | `products:read`  |
| PATCH  | `/products/:id`              | `products:write` |
| GET    | `/orders`, `/orders/:id`     | `orders:read`    |

Stock and price updates accept JSON such as `{"stock": 12}` or `{"priceCents": 12900}`. Order responses include buyer details.

Other endpoints: `GET /health` checks the app; `POST /api/chat` serves the browser's support chat.
