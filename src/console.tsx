import { Hono } from 'hono'
import { csrf } from 'hono/csrf'
import { createMiddleware } from 'hono/factory'
import { isScope, issueApiKey } from './apikeys.ts'
import { authenticate, endSession, requireRole, requireSession, startSession, type SessionEnv } from './auth.ts'
import { store } from './store.ts'
import type { Tenant } from './types.ts'
import { BackofficePage, KeyIssuedPage, LoginPage, TenantPage } from './views.tsx'

type TenantEnv = SessionEnv & { Variables: { tenant: Tenant; base: string } }

const noStore = createMiddleware(async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
})

// Never takes a tenant from the URL. The mounting app decides the tenant and sets it on the context.
const tenantRoutes = new Hono<TenantEnv>()
  .get('/', async (c) => {
    const { tenant, base, account } = c.var
    const [products, orders, keys] = await Promise.all([store.listProducts(tenant.id), store.listOrders(tenant.id), store.listApiKeys(tenant.id)])
    return c.html(<TenantPage account={account} tenant={tenant} base={base} products={products} orders={orders} keys={keys} />)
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
