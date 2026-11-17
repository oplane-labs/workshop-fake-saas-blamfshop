import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import { secureHeaders } from 'hono/secure-headers'
import { requireApiKey, requireScope, type ApiEnv } from './apikeys.ts'
import { backoffice, login, merchant } from './console.tsx'
import { store } from './store.ts'
import { HomePage, ShopPage } from './views.tsx'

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
  .route('/', login)
  .route('/merchant', merchant)
  .route('/backoffice', backoffice)
  .route('/api/v1', api)

app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse()
  console.error(err)
  return c.json({ error: 'internal error' }, 500)
})

export default app
