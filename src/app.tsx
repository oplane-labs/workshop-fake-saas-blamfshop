import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import { csrf } from 'hono/csrf'
import { secureHeaders } from 'hono/secure-headers'
import { requireAdmin, type AdminEnv } from './admin-auth.ts'
import { isScope, issueApiKey, requireApiKey, requireScope, type ApiEnv } from './apikeys.ts'
import { store } from './store.ts'
import { AdminHomePage, AdminTenantPage, HomePage, KeyIssuedPage, ShopPage } from './views.tsx'

const FEATURED = ['klompa', 'springkruka', 'ogonbank', 'blamfstol', 'skvalp', 'gunghast', 'puffbjorn', 'knabord', 'burkfolk', 'zebbla', 'flingskav', 'tapall']

const api = new Hono<ApiEnv>()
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
    const stock = body?.stock
    if (!Number.isInteger(stock) || stock < 0 || stock > 100_000) {
      return c.json({ error: 'stock must be an integer between 0 and 100000' }, 400)
    }
    const product = await store.setStock(c.var.apiKey.tenantId, c.req.param('id'), stock)
    return product ? c.json(product) : c.json({ error: 'not found' }, 404)
  })
  .get('/orders', requireScope('orders:read'), async (c) =>
    c.json({ orders: await store.listOrders(c.var.apiKey.tenantId) }),
  )
  .get('/orders/:id', requireScope('orders:read'), async (c) => {
    const order = await store.getOrder(c.var.apiKey.tenantId, c.req.param('id'))
    return order ? c.json(order) : c.json({ error: 'not found' }, 404)
  })

const admin = new Hono<AdminEnv>()
  .use(requireAdmin, csrf())
  .use(async (c, next) => {
    await next()
    c.header('Cache-Control', 'no-store')
  })
  .get('/', async (c) => c.html(<AdminHomePage user={c.var.adminUser} tenants={await store.listTenants()} />))
  .get('/tenants/:tenantId', async (c) => {
    const tenantId = c.req.param('tenantId')
    const tenant = await store.getTenant(tenantId)
    if (!tenant) return c.notFound()
    const [products, orders, keys] = await Promise.all([
      store.listProducts(tenantId),
      store.listOrders(tenantId),
      store.listApiKeys(tenantId),
    ])
    return c.html(<AdminTenantPage tenant={tenant} products={products} orders={orders} keys={keys} />)
  })
  .post('/tenants/:tenantId/keys', async (c) => {
    const tenant = await store.getTenant(c.req.param('tenantId'))
    if (!tenant) return c.notFound()
    const form = await c.req.parseBody({ all: true })
    const label = String(form.label ?? '').trim()
    const scopes = [form.scopes ?? []].flat().map(String)
    if (!label || label.length > 64 || !scopes.length || !scopes.every(isScope)) {
      return c.text('Label (1-64 chars) and at least one valid scope are required', 400)
    }
    const { key, secret } = issueApiKey(tenant.id, label, scopes, c.var.adminUser)
    await store.putApiKey(key)
    return c.html(<KeyIssuedPage tenant={tenant} apiKey={key} secret={secret} />)
  })
  .post('/tenants/:tenantId/keys/:keyId/revoke', async (c) => {
    const tenantId = c.req.param('tenantId')
    await store.revokeApiKey(tenantId, c.req.param('keyId'))
    return c.redirect(`/admin/tenants/${encodeURIComponent(tenantId)}`, 303)
  })

const app = new Hono()
  .use(secureHeaders())
  .use(bodyLimit({ maxSize: 64 * 1024 }))
  .get('/health', (c) => c.json({ status: 'ok' }))
  .get('/', async (c) => {
    const tenants = await store.listTenants()
    const shops = await Promise.all(tenants.map(async (tenant) => ({ tenant, products: await store.listProducts(tenant.id) })))
    const all = shops.flatMap(({ tenant, products }) => products.map((p) => ({ p, shop: tenant.name })))
    const featured = FEATURED.map((id) => all.find(({ p }) => p.id === id)).filter((f) => f !== undefined)
    return c.html(<HomePage shops={shops} featured={featured} />)
  })
  .get('/shops/:tenantId', async (c) => {
    const tenant = await store.getTenant(c.req.param('tenantId'))
    if (!tenant) return c.notFound()
    return c.html(<ShopPage tenant={tenant} products={await store.listProducts(tenant.id)} />)
  })
  .route('/admin', admin)
  .route('/api/v1', api)

app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse()
  console.error(err)
  return c.json({ error: 'internal error' }, 500)
})

export default app
