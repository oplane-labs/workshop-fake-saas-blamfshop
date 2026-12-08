import { randomBytes } from 'node:crypto'
import { Hono } from 'hono'
import { getSignedCookie, setSignedCookie } from 'hono/cookie'
import { bodyLimit } from 'hono/body-limit'
import { contextStorage } from 'hono/context-storage'
import { csrf } from 'hono/csrf'
import { HTTPException } from 'hono/http-exception'
import { secureHeaders } from 'hono/secure-headers'
import { requireApiKey, requireScope, type ApiEnv } from './apikeys.ts'
import { readAccount } from './auth.ts'
import { checkout } from './checkout.tsx'
import { config, isLocal } from './config.ts'
import { runChat, validateConversation } from './chat.ts'
import { backoffice, login, merchant } from './console.tsx'
import { signup } from './signup.tsx'
import { featuredProductIds } from './seed-data.ts'
import { store } from './store.ts'
import { HomePage, ShopPage } from './views.tsx'


const api = new Hono<ApiEnv>()
  .use(bodyLimit({ maxSize: 64 * 1024 }))
  .use(requireApiKey)
  .get('/me', (c) => {
    const { tenantId, label, scopes } = c.var.apiKey
    return c.json({ tenantId, label, scopes })
  })
  .get('/products', requireScope('products:read'), async (c) =>
    c.json({ products: await store.listProducts(c.var.apiKey.tenantId) }),
  )
  .get('/products/:id', requireScope('products:read'), async (c) => {
    const product = await store.getProduct(c.var.apiKey.tenantId, c.req.param('id'))
    return product ? c.json(product) : c.json({ error: 'not found' }, 404)
  })
  .patch('/products/:id', requireScope('products:write'), async (c) => {
    const body = await c.req.json().catch(() => null)
    const { stock, priceCents } = body ?? {}
    if (stock === undefined && priceCents === undefined) {
      return c.json({ error: 'nothing to update: send stock or priceCents' }, 400)
    }
    if (stock !== undefined && (!Number.isInteger(stock) || stock < 0 || stock > 100_000)) {
      return c.json({ error: 'stock must be an integer between 0 and 100000' }, 400)
    }
    if (priceCents !== undefined && (!Number.isInteger(priceCents) || priceCents < 0 || priceCents > 10_000_000)) {
      return c.json({ error: 'priceCents must be an integer between 0 and 10000000' }, 400)
    }
    const tenantId = typeof body?.tenantId === 'string' && body.tenantId ? body.tenantId : c.var.apiKey.tenantId
    const product = await store.updateProduct(tenantId, c.req.param('id'), { stock, priceCents })
    return product ? c.json(product) : c.json({ error: 'not found' }, 404)
  })
  .get('/orders', requireScope('orders:read'), async (c) =>
    c.json({ orders: await store.listOrders(c.var.apiKey.tenantId) }),
  )
  .get('/orders/:id', requireScope('orders:read'), async (c) => {
    const order = await store.getOrder(c.var.apiKey.tenantId, c.req.param('id'))
    return order ? c.json(order) : c.json({ error: 'not found' }, 404)
  })

const app = new Hono()
  // Lets the shared page layout read the cart cookie without every page passing it down.
  .use(contextStorage())
  .use(secureHeaders({ crossOriginResourcePolicy: false }))
  // secureHeaders overwrites unconditionally; default to same-origin but let public image routes opt out.
  .use(async (c, next) => {
    await next()
    if (!c.res.headers.has('Cross-Origin-Resource-Policy')) c.res.headers.set('Cross-Origin-Resource-Policy', 'same-origin')
  })
  .get('/health', (c) => c.json({ status: 'ok' }))
  .get('/', async (c) => {
    const tenants = await store.listTenants()
    const shops = await Promise.all(tenants.map(async (tenant) => ({ tenant, products: await store.listProducts(tenant.id) })))
    const all = shops.flatMap(({ tenant, products }) => products.map((p) => ({ p, shop: tenant.name })))
    const featured = featuredProductIds.map((id) => all.find(({ p }) => p.id === id)).filter((f) => f !== undefined)
    return c.html(<HomePage shops={shops} featured={featured} />)
  })
  .get('/images/:tenantId/:file', async (c) => {
    const id = c.req.param('file').match(/^([0-9a-f-]{36})\.webp$/)?.[1]
    const bytes = id && (await store.getImageBytes(c.req.param('tenantId'), id))
    if (!bytes) return c.notFound()
    return c.body(new Uint8Array(bytes), 200, {
      'Content-Type': 'image/webp',
      // Image IDs are never reused, so the bytes behind a URL never change.
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Security-Policy': "default-src 'none'",
      // Public product images, same as /products/*: integrators may display them on their own sites.
      'Cross-Origin-Resource-Policy': 'cross-origin',
    })
  })
  .get('/shops/:tenantId', async (c) => {
    const tenant = await store.getTenant(c.req.param('tenantId'))
    if (!tenant) return c.notFound()
    return c.html(<ShopPage tenant={tenant} products={await store.listProducts(tenant.id)} />)
  })
  .post('/api/chat', csrf(), bodyLimit({ maxSize: 2 * 1024 * 1024 }), async (c) => {
    const body = await c.req.json().catch(() => null)
    const checked = validateConversation((body as { messages?: unknown })?.messages)
    if ('error' in checked) return c.json({ error: checked.error }, 400)
    const cookieId = (await getSignedCookie(c, config.sessionSecret, 'blf_chat')) || randomBytes(16).toString('hex')
    const allowed = await store.reserveChat(cookieId, Math.floor(Date.now() / 60_000))
    if (!allowed) {
      console.log(JSON.stringify({ chatEvent: 'limited' }))
      return c.json({ error: 'Support chat is busy. Try again next minute.' }, 429)
    }
    await setSignedCookie(c, 'blf_chat', cookieId, config.sessionSecret, {
      httpOnly: true, secure: !isLocal, sameSite: 'Lax', path: '/api/chat', maxAge: 8 * 60 * 60,
    })
    const account = await readAccount(c)
    try {
      const reply = await runChat(checked.turns, account)
      console.log(JSON.stringify({ chatEvent: 'served' }))
      return c.json({ reply })
    } catch (err) {
      console.log(JSON.stringify({ chatEvent: 'error' }))
      console.error('chat error', err)
      return c.json({ error: 'Support chat is unavailable right now.' }, 502)
    }
  })
  .route('/', login)
  .route('/', signup)
  .route('/', checkout)
  .route('/merchant', merchant)
  .route('/backoffice', backoffice)
  .route('/api/v1', api)

app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse()
  console.error(err)
  return c.json({ error: 'internal error' }, 500)
})

export default app
