import { randomBytes } from 'node:crypto'
import { Hono } from 'hono'
import { csrf } from 'hono/csrf'
import { createMiddleware } from 'hono/factory'
import { isScope, issueApiKey } from './apikeys.ts'
import { authenticate, endSession, requireRole, requireSession, startSession, type SessionEnv } from './auth.ts'
import { store } from './store.ts'
import { productImages } from './seed-data.ts'
import type { Product, Tenant } from './types.ts'
import { BackofficePage, KeyIssuedPage, LoginPage, ProductFormPage, ProductsPage, TenantPage } from './views.tsx'

type TenantEnv = SessionEnv & { Variables: { tenant: Tenant; base: string } }

const noStore = createMiddleware(async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
})

type ProductInput = Omit<Product, 'tenantId' | 'id'>

function parseProduct(form: Record<string, unknown>): { input: ProductInput; errors: string[] } {
  const text = (k: string) => String(form[k] ?? '').trim()
  const input: ProductInput = {
    name: text('name'),
    kind: text('kind'),
    description: text('description'),
    image: text('image'),
    priceCents: Math.round(Number(text('price') || NaN) * 100),
    stock: Number(text('stock') || NaN),
  }
  const errors = [
    !input.name || input.name.length > 60 ? 'Name is required, max 60 characters.' : '',
    !input.kind || input.kind.length > 40 ? 'Kind is required, max 40 characters.' : '',
    input.description.length > 200 ? 'Description is max 200 characters.' : '',
    !productImages.includes(input.image) ? 'Pick an image from the library.' : '',
    !Number.isInteger(input.priceCents) || input.priceCents < 0 || input.priceCents > 10_000_000 ? 'Price must be between 0 and 100000.' : '',
    !Number.isInteger(input.stock) || input.stock < 0 || input.stock > 100_000 ? 'Stock must be a whole number between 0 and 100000.' : '',
  ].filter(Boolean)
  return { input, errors }
}

const slug = (name: string) =>
  name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'product'

// Never takes a tenant from the URL. The mounting app decides the tenant and sets it on the context.
const tenantRoutes = new Hono<TenantEnv>()
  .get('/', async (c) => {
    const { tenant, base, account } = c.var
    const [orders, keys] = await Promise.all([store.listOrders(tenant.id), store.listApiKeys(tenant.id)])
    return c.html(<TenantPage account={account} tenant={tenant} base={base} orders={orders} keys={keys} />)
  })
  .post('/keys', async (c) => {
    const { tenant, base, account } = c.var
    const form = await c.req.parseBody({ all: true })
    const label = String(form.label ?? '').trim()
    const scopes = [form.scopes ?? []].flat().map(String)
    if (!label || label.length > 64 || !scopes.length || !scopes.every(isScope)) {
      return c.text('Label (1-64 chars) and at least one valid scope are required', 400)
    }
    const { key, secret } = issueApiKey(tenant.id, label, scopes, account.username)
    await store.putApiKey(key)
    return c.html(<KeyIssuedPage account={account} tenant={tenant} base={base} apiKey={key} secret={secret} />)
  })
  .post('/keys/:keyId/revoke', async (c) => {
    await store.revokeApiKey(c.var.tenant.id, c.req.param('keyId'))
    return c.redirect(c.var.base, 303)
  })
  .get('/products', async (c) => {
    const { tenant, base, account } = c.var
    return c.html(<ProductsPage account={account} tenant={tenant} base={base} products={await store.listProducts(tenant.id)} />)
  })
  .get('/products/new', (c) => c.html(<ProductFormPage account={c.var.account} tenant={c.var.tenant} base={c.var.base} images={productImages} />))
  .post('/products', async (c) => {
    const { tenant, base, account } = c.var
    const { input, errors } = parseProduct(await c.req.parseBody())
    if (errors.length) return c.html(<ProductFormPage account={account} tenant={tenant} base={base} images={productImages} values={input} errors={errors} />, 400)
    const product = { ...input, tenantId: tenant.id, id: `${slug(input.name)}-${randomBytes(2).toString('hex')}` }
    if (!(await store.createProduct(product))) return c.text('Product ID collision, try again', 409)
    return c.redirect(`${base}/products`, 303)
  })
  .get('/products/:id/edit', async (c) => {
    const { tenant, base, account } = c.var
    const product = await store.getProduct(tenant.id, c.req.param('id'))
    if (!product) return c.notFound()
    return c.html(<ProductFormPage account={account} tenant={tenant} base={base} images={productImages} productId={product.id} values={product} />)
  })
  .post('/products/:id', async (c) => {
    const { tenant, base, account } = c.var
    const id = c.req.param('id')
    const { input, errors } = parseProduct(await c.req.parseBody())
    if (errors.length) return c.html(<ProductFormPage account={account} tenant={tenant} base={base} images={productImages} productId={id} values={input} errors={errors} />, 400)
    if (!(await store.replaceProduct({ ...input, tenantId: tenant.id, id }))) return c.notFound()
    return c.redirect(`${base}/products`, 303)
  })
  .post('/products/:id/delete', async (c) => {
    await store.deleteProduct(c.var.tenant.id, c.req.param('id'))
    return c.redirect(`${c.var.base}/products`, 303)
  })

export const merchant = new Hono<TenantEnv>()
  .use(noStore, csrf(), requireSession, requireRole('merchant'))
  .use(async (c, next) => {
    const account = c.var.account
    const tenant = account.role === 'merchant' ? await store.getTenant(account.tenantId) : undefined
    if (!tenant) return c.text('Forbidden', 403)
    c.set('tenant', tenant)
    c.set('base', '/merchant')
    await next()
  })
  .route('/', tenantRoutes)

export const backoffice = new Hono<TenantEnv>()
  .use(noStore, csrf(), requireSession, requireRole('backoffice'))
  .get('/', async (c) => c.html(<BackofficePage account={c.var.account} tenants={await store.listTenants()} />))
  .use('/tenants/:tenantId/*', async (c, next) => {
    const tenant = await store.getTenant(c.req.param('tenantId'))
    if (!tenant) return c.notFound()
    c.set('tenant', tenant)
    c.set('base', `/backoffice/tenants/${encodeURIComponent(tenant.id)}`)
    await next()
  })
  .route('/tenants/:tenantId', tenantRoutes)

const home = (role: string) => (role === 'backoffice' ? '/backoffice' : '/merchant')

export const login = new Hono()
  .use(noStore, csrf())
  .get('/login', (c) => c.html(<LoginPage />))
  .post('/login', async (c) => {
    const form = await c.req.parseBody()
    const username = String(form.username ?? '').trim().toLowerCase()
    const account = await authenticate(username, String(form.password ?? ''))
    if (!account) return c.html(<LoginPage error="Wrong username or password." username={username} />, 401)
    await startSession(c, account.username)
    return c.redirect(home(account.role), 303)
  })
  .post('/logout', (c) => {
    endSession(c)
    return c.redirect('/', 303)
  })
