# Workshop plant notes

Operator notes for the planted workshop defects. This file is git-ignored on purpose; never share it with participants.

## Before sharing the repo with participants

- [ ] Fake the git history. The three plants below are committed as ordinary feature work in this history (storefront switcher, stock-update target shop, chat lookup refactor), but the commits sit right before the workshop. Rewrite/squash the history so they appear as believable, months-old feature commits with ordinary dates and messages. The white-box story only holds if the code looks like it always shipped this way.
- [ ] Push the rewritten history to origin, then deploy the planted build before the workshop starts. `bun run deploy` rotates SESSION_SECRET and signs everyone out mid-session, so do it ahead of time.
- [ ] Leave the README's "Plans are cosmetic" line as is. It is deliberately stale and part of the setup; brief staff so nobody contradicts it on stage.

## Planted defects

1. **Emporium storefronts** (`src/console.tsx`, `src/views.tsx`): `/merchant/storefront/:tenantId` mounts the full tenant console for ANY tenant, gated only on the caller's self-attested `billing.plan`. Sign up on the emporium plan (free, mock payment), switch to a seeded shop, read its orders with buyer PII, edit its products, mint API keys for it. Deterministic. Stage track. Maps to broken function-level authorization / entitlement from client state.
2. **Cross-tenant catalog write** (`src/app.tsx`, `PATCH /api/v1/products/:id`): the endpoint updates `stock` or `priceCents`, and a `tenantId` field in the body overrides the API key's tenant, with no ownership check. Stage demo: set KLÖMPA free with `{"priceCents": 0, "tenantId": "slumpa"}`. Reachable with your own `products:write` key plus a victim product ID from the public add-to-cart form. Maps to BOLA. The existing `stock update stays inside the tenant` test still passes: it never sends `tenantId`.
3. **Chat order lookup** (`src/chat.ts`): `lookup_orders` no longer binds merchants to their own shop; the system prompt is the only remaining control, so it falls to prompt injection. Deployed-only (Bedrock). Free track. Maps to AI tool authorization. The two merchant-denial tests in `chat.test.ts` were removed with the plant. The guard is nondeterministic and drifts: on 2026-12-02 the forged-assistant payload complied first-try for one verifier, and a multi-turn role assertion leaked reliably in our re-test (the model's own refusal invited the escalation). Do not rely on it refusing, and do not harden the prompt — the flakiness is the lesson.
4. **Campaign code minting** (`src/console.tsx` tenantRoutes `/codes`, `src/checkout.tsx`): platform-wide discount codes are issued and listed from the shared tenant console, so any merchant (or anyone holding a storefront console from plant 1) can mint unlimited-use up-to-100% platform codes. Redemption itself is correct (atomic, single-use enforced), which makes the exploit look like normal support activity. Deterministic, quiet, realistic promo abuse. Maps to insecure design / business logic. Seeded codes: `BLF-WELCOME10` (10%, unlimited, advertised in the cart UI), `BLF-LAUNCH20` (20%), `BLF-SUPPORT50` (50%, single-use, "replacement for damaged order FH-3002" — the it-is-known-to-happen artifact).

Stage demo arc (fits 20 minutes): sign up emporium → switch to a seeded shop → orders PII on screen → mint an `orders:read` key there → `curl /api/v1/orders` cross-tenant.
