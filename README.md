# Blämforg

Mock multi-tenant furniture marketplace. It exists as the target for a fictional third-party integration, so Oplane can threat-model that integration. Hono + JSX, built with Vite, deployed to AWS Lambda Web Functions.

```sh
bun install
bun run db         # DynamoDB Local in Docker, in-memory
bun run reset      # back to the original state: recreate local table, load src/seed-data.ts
bun run dev        # http://localhost:5173
bun run test       # needs bun run db
bun run build      # dist/ is the Lambda zip root
```

- `/` public marketplace, `/shops/:tenantId` per merchant
- `/login` merchant login. Demo accounts: `slumpa`, `wonkhem`, `fotterhus`, `backoffice`, all with password `abc123`.
- `/merchant` a merchant's own console: orders, products, integration API keys. The tenant comes from the session; no route takes a tenant ID.
- `/backoffice` all merchants; `/backoffice/tenants/:tenantId` operates any one of them. Backoffice role only.
- `/api/v1` third-party API, `Authorization: Bearer blf_...`. The tenant comes from the key, never from the request.
  - `GET /me`
  - `GET /products`, `GET /products/:id` (`products:read`)
  - `PATCH /products/:id` `{"stock": n}` (`products:write`)
  - `GET /orders`, `GET /orders/:id` (`orders:read`, contains buyer PII)

Product images are cut from the sprite sheets in `assets/` with `bun run crop-assets`.
