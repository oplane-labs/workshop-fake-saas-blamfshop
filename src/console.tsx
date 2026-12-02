import { randomUUID } from 'node:crypto'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { csrf } from 'hono/csrf'
import { createMiddleware } from 'hono/factory'
import { isScope, issueApiKey } from './apikeys.ts'
import { authenticate, endSession, requireRole, requireSession, startSession, type SessionEnv } from './auth.ts'
import { store } from './store.ts'
import { processUpload, UPLOAD, uploadedImagePath } from './images.ts'
import { seedImagesFor } from './seed-data.ts'
import type { Product, Tenant } from './types.ts'
import { BackofficePage, CodesPage, KeyIssuedPage, LoginPage, ProductFormPage, ProductsPage, TenantPage } from './views.tsx'

type TenantEnv = SessionEnv & { Variables: { tenant: Tenant; base: string; storefronts?: Tenant[] } }

const noStore = createMiddleware(async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
})

type ProductInput = Omit<Product, 'tenantId' | 'id'>

function parseProduct(form: Record<string, unknown>, library: string[]): { input: ProductInput; errors: string[] } {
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
    !library.includes(input.image) ? 'Pick an image from your library or upload one.' : '',
    !Number.isInteger(input.priceCents) || input.priceCents < 0 || input.priceCents > 10_000_000 ? 'Price must be between 0 and 100000.' : '',
    !Number.isInteger(input.stock) || input.stock < 0 || input.stock > 100_000 ? 'Stock must be a whole number between 0 and 100000.' : '',
  ].filter(Boolean)
  return { input, errors }
}

// A tenant can only use its own seeded images and its own uploads, newest first.
async function tenantImages(tenantId: string) {
  const uploads = (await store.listImageIds(tenantId)).map((id) => uploadedImagePath(tenantId, id))
  return [...uploads, ...seedImagesFor(tenantId)]
}

const smallBody = bodyLimit({ maxSize: 64 * 1024 })
// Multipart overhead on top of the largest accepted image.
const uploadBody = bodyLimit({ maxSize: UPLOAD.maxBytes + 1024 * 1024, onError: (c) => c.text('Image is larger than 5 MB.', 413) })

async function saveProduct(c: Context<TenantEnv>, productId?: string) {
  const { tenant, base, account } = c.var
  const form = await c.req.parseBody()
  const library = await tenantImages(tenant.id)
  const upload = form.upload instanceof File && form.upload.size > 0 ? form.upload : undefined
  const imageId = randomUUID()
  if (upload) form.image = uploadedImagePath(tenant.id, imageId)
  const { input, errors } = parseProduct(form, upload ? [...library, String(form.image)] : library)
  const processed = upload && !errors.length ? await processUpload(upload) : undefined
  if (processed && 'error' in processed) errors.push(processed.error)
  if (errors.length) {
    const values = upload ? { ...input, image: '' } : input
    return c.html(<ProductFormPage account={account} tenant={tenant} base={base} images={library} productId={productId} values={values} errors={errors} />, 400)
  }
  if (processed && 'bytes' in processed) await store.putImage(tenant.id, imageId, processed.bytes)
  const product = { ...input, tenantId: tenant.id, id: productId ?? randomUUID() }
  const saved = productId ? await store.replaceProduct(product) : await store.createProduct(product)
  if (!saved) return productId ? c.notFound() : c.text('Product ID collision, try again', 409)
  return c.redirect(`${base}/products`, 303)
}

// Never takes a tenant from the URL. The mounting app decides the tenant and sets it on the context.
const tenantRoutes = new Hono<TenantEnv>()
  .get('/', async (c) => {
    const { tenant, base, account } = c.var
    const [orders, keys, products, billing] = await Promise.all([store.listOrders(tenant.id), store.listApiKeys(tenant.id), store.listProducts(tenant.id), store.getBilling(tenant.id)])
    const productNames = Object.fromEntries(products.map((p) => [p.id, p.name]))
    return c.html(<TenantPage account={account} tenant={tenant} base={base} orders={orders} keys={keys} productNames={productNames} billing={billing} storefronts={c.var.storefronts} />)
  })
  .post('/keys', smallBody, async (c) => {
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
  // Campaign codes are a Blämfshöp platform thing; the console surfaces them next to the shop's own tools.
  .get('/codes', async (c) => {
    const { account, tenant, base } = c.var
    return c.html(<CodesPage account={account} tenant={tenant} base={base} discounts={await store.listDiscounts()} />)
  })
  .post('/codes', smallBody, async (c) => {
    const { account, base } = c.var
    const form = await c.req.parseBody()
    const code = String(form.code ?? '').trim().toUpperCase()
    const label = String(form.label ?? '').trim()
    const percent = Number(String(form.percent ?? '').trim())
    const maxUses = String(form.maxUses ?? '').trim()
    const errors = [
      !/^[A-Z0-9-]{4,24}$/.test(code) ? 'Code is 4 to 24 characters: A-Z, 0-9 and dashes.' : '',
      !label || label.length > 80 ? 'Label is required, max 80 characters.' : '',
      !Number.isInteger(percent) || percent < 1 || percent > 100 ? 'Percent must be a whole number between 1 and 100.' : '',
      maxUses !== '' && (!Number.isInteger(Number(maxUses)) || Number(maxUses) < 1) ? 'Max uses must be a whole number of 1 or more.' : '',
    ].filter(Boolean)
    if (errors.length) return c.text(errors.join(' '), 400)
    await store.putDiscount({
      code,
      label,
      percent,
      ...(maxUses !== '' && { maxUses: Number(maxUses) }),
      used: 0,
      createdAt: new Date().toISOString(),
      createdBy: account.username,
    })
    return c.redirect(`${base}/codes`, 303)
  })
  .get('/products', async (c) => {
    const { tenant, base, account } = c.var
    return c.html(<ProductsPage account={account} tenant={tenant} base={base} products={await store.listProducts(tenant.id)} />)
  })
  .get('/products/new', async (c) => {
    const { tenant, base, account } = c.var
    return c.html(<ProductFormPage account={account} tenant={tenant} base={base} images={await tenantImages(tenant.id)} />)
  })
  .post('/products', uploadBody, (c) => saveProduct(c))
  .get('/products/:id/edit', async (c) => {
    const { tenant, base, account } = c.var
    const product = await store.getProduct(tenant.id, c.req.param('id'))
    if (!product) return c.notFound()
    return c.html(<ProductFormPage account={account} tenant={tenant} base={base} images={await tenantImages(tenant.id)} productId={product.id} values={product} />)
  })
  .post('/products/:id', uploadBody, (c) => saveProduct(c, c.req.param('id')))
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
    const billing = await store.getBilling(tenant.id)
    c.set('tenant', tenant)
    c.set('base', '/merchant')
    // The Emporium plan covers every storefront on Blämfshöp, not only the shop the account owns.
    c.set('storefronts', billing?.plan === 'emporium' ? await store.listTenants() : undefined)
    await next()
  })
  .route('/', tenantRoutes)
  .use('/storefront/:tenantId/*', async (c, next) => {
    if (!c.var.storefronts) return c.text('Forbidden', 403)
    const tenant = await store.getTenant(c.req.param('tenantId'))
    if (!tenant) return c.notFound()
    c.set('tenant', tenant)
    c.set('base', `/merchant/storefront/${encodeURIComponent(tenant.id)}`)
    await next()
  })
  .route('/storefront/:tenantId', tenantRoutes)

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
  .post('/login', smallBody, async (c) => {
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
