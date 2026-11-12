# Haunted Furniture Exchange

Mock multi-tenant SaaS used as an integration target for Oplane demos. Hono + JSX, built with Vite, deployed to AWS Lambda Web Functions.

```sh
bun install
bun run dev        # http://localhost:5173, APP_ENV=local skips the IdP
bun run test
bun run build      # dist/index.js, self-contained
```

- `/` public marketplace
- `/admin` operator console: browse tenants, issue and revoke integration API keys
- `/api/v1` third-party API, `Authorization: Bearer hfk_...`. The tenant comes from the key, never from the request.
  - `GET /me`
  - `GET /products`, `GET /products/:id` (`products:read`)
  - `PATCH /products/:id` `{"stock": n}` (`products:write`)
  - `GET /orders`, `GET /orders/:id` (`orders:read`, contains buyer PII)

Catalog lives in `src/seed-data.ts`.
