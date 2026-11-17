import { beforeAll, describe, expect, test } from 'bun:test'
import { loadSeedData, recreateLocalTable } from '../scripts/reset.ts'
import app from './app.tsx'
import { products, seedProductId } from './seed-data.ts'

const KLOMPA = seedProductId('slumpa', 'klompa')
const SKVALP = seedProductId('wonkhem', 'skvalp')
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const origin = 'http://localhost'

beforeAll(async () => {
  await recreateLocalTable()
  await loadSeedData()
})

const form = (fields: Record<string, string | string[]>) => {
  const body = new URLSearchParams()
  for (const [k, v] of Object.entries(fields)) [v].flat().forEach((x) => body.append(k, x))
  return body
}

async function login(username: string, password = 'abc123') {
  const res = await app.request('/login', { method: 'POST', body: form({ username, password }), headers: { origin } })
  const cookie = res.headers.get('set-cookie')?.split(';')[0]
  return { res, cookie: cookie ?? '' }
}

const as = (cookie: string) => ({
  get: (path: string) => app.request(path, { headers: { cookie } }),
  post: (path: string, fields: Record<string, string | string[]> = {}) =>
    app.request(path, { method: 'POST', body: form(fields), headers: { cookie, origin } }),
})

async function issueKey(cookie: string, base: string, scopes: string[]) {
  const res = await as(cookie).post(`${base}/keys`, { label: 'test', scopes })
  expect(res.status).toBe(200)
  return (await res.text()).match(/blf_[\w-]+/)![0]
}

const api = (key: string, path: string, init: RequestInit = {}) =>
  app.request(`/api/v1${path}`, { ...init, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' } })

test('seeded product IDs are unique, stable UUIDv5', () => {
  const ids = products.map((p) => p.id)
  expect(new Set(ids).size).toBe(ids.length)
  expect(ids.every((id) => UUID.test(id) && id[14] === '5')).toBe(true)
  expect(seedProductId('slumpa', 'klompa')).toBe(KLOMPA)
})

test('public pages render', async () => {
  for (const path of ['/', '/shops/fotterhus', '/login']) expect((await app.request(path)).status).toBe(200)
})

describe('login', () => {
  test('consoles require a session', async () => {
    for (const path of ['/merchant', '/backoffice', '/backoffice/tenants/slumpa']) {
      const res = await app.request(path)
      expect(res.status).toBe(303)
      expect(res.headers.get('location')).toBe('/login')
    }
  })

  test('wrong password and unknown user are rejected the same way', async () => {
    const wrong = await login('slumpa', 'nope')
    const unknown = await login('nobody')
    expect(wrong.res.status).toBe(401)
    expect(unknown.res.status).toBe(401)
    expect(wrong.cookie).toBe('')
  })

  test('merchant lands on own console, backoffice on the merchant list', async () => {
    expect((await login('slumpa')).res.headers.get('location')).toBe('/merchant')
    expect((await login('backoffice')).res.headers.get('location')).toBe('/backoffice')
  })

  test('tampered session cookie is rejected', async () => {
    const { cookie } = await login('slumpa')
    const forged = cookie.replace('slumpa', 'backoffice')
    expect((await as(forged).get('/backoffice')).status).toBe(303)
  })

  test('cross-origin login post is rejected', async () => {
    const res = await app.request('/login', { method: 'POST', body: form({ username: 'slumpa', password: 'abc123' }), headers: { origin: 'https://evil.example' } })
    expect(res.status).toBe(403)
  })
})

describe('tenant separation in the console', () => {
  test('merchant sees only own orders', async () => {
    const { cookie } = await login('slumpa')
    const page = await (await as(cookie).get('/merchant')).text()
    expect(page).toContain('SL-1001')
    expect(page).not.toContain('WH-2001')
    expect(page).not.toContain('FH-3001')
  })

  test('merchant cannot reach backoffice routes', async () => {
    const { cookie } = await login('slumpa')
    expect((await as(cookie).get('/backoffice')).status).toBe(403)
    expect((await as(cookie).get('/backoffice/tenants/wonkhem')).status).toBe(403)
    expect((await as(cookie).post('/backoffice/tenants/wonkhem/keys', { label: 'x', scopes: 'orders:read' })).status).toBe(403)
  })

  test('backoffice can operate any merchant but has no merchant console', async () => {
    const { cookie } = await login('backoffice')
    const page = await (await as(cookie).get('/backoffice/tenants/wonkhem')).text()
    expect(page).toContain('WH-2001')
    expect((await as(cookie).get('/merchant')).status).toBe(403)
    const key = await issueKey(cookie, '/backoffice/tenants/wonkhem', ['orders:read'])
    expect((await (await api(key, '/me')).json()).tenantId).toBe('wonkhem')
  })

  test('merchant cannot revoke another tenant key', async () => {
    const office = (await login('backoffice')).cookie
    const key = await issueKey(office, '/backoffice/tenants/fotterhus', ['products:read'])
    const page = await (await as(office).get('/backoffice/tenants/fotterhus')).text()
    const keyId = page.match(/keys\/([\w-]+)\/revoke/)![1]
    const slumpa = (await login('slumpa')).cookie
    await as(slumpa).post(`/merchant/keys/${keyId}/revoke`)
    expect((await api(key, '/products')).status).toBe(200)
  })
})

describe('product management', () => {
  const valid = { name: 'GRÖMBLA', kind: 'Armchair', description: 'Hums when sat on.', price: '199.50', stock: '5', image: '/products/a02.webp' }

  test('create, edit and delete a product', async () => {
    const m = as((await login('slumpa')).cookie)
    const created = await m.post('/merchant/products', valid)
    expect(created.status).toBe(303)
    const list = await (await m.get('/merchant/products')).text()
    const ids = [...list.matchAll(/products\/([0-9a-f-]{36})\/edit/g)].map((m) => m[1])
    const seeded = new Set(products.map((p) => p.id))
    const id = ids.find((x) => !seeded.has(x))!
    expect(id).toMatch(UUID)
    expect(await (await app.request('/shops/slumpa')).text()).toContain('GRÖMBLA')

    expect((await m.post(`/merchant/products/${id}`, { ...valid, price: '10', stock: '0' })).status).toBe(303)
    const edited = await (await m.get(`/merchant/products/${id}/edit`)).text()
    expect(edited).toContain('value="10"')

    expect((await m.post(`/merchant/products/${id}/delete`)).status).toBe(303)
    expect((await m.get(`/merchant/products/${id}/edit`)).status).toBe(404)
  })

  test('invalid input is rejected', async () => {
    const m = as((await login('slumpa')).cookie)
    for (const bad of [{ name: '' }, { price: '' }, { price: '-1' }, { stock: '1.5' }, { image: 'https://evil.example/x.png' }]) {
      expect((await m.post('/merchant/products', { ...valid, ...bad })).status).toBe(400)
    }
  })

  test('merchant cannot edit or delete another tenant product', async () => {
    const m = as((await login('wonkhem')).cookie)
    expect((await m.get(`/merchant/products/${KLOMPA}/edit`)).status).toBe(404)
    expect((await m.post(`/merchant/products/${KLOMPA}`, valid)).status).toBe(404)
    await m.post(`/merchant/products/${KLOMPA}/delete`)
    expect(await (await app.request('/shops/slumpa')).text()).toContain('KLÖMPA')
  })

  test('backoffice manages any merchant catalog', async () => {
    const b = as((await login('backoffice')).cookie)
    expect((await b.post('/backoffice/tenants/fotterhus/products', { ...valid, name: 'OFFICEPLANT' })).status).toBe(303)
    expect(await (await app.request('/shops/fotterhus')).text()).toContain('OFFICEPLANT')
  })
})

describe('integration API', () => {
  test('key only sees its own tenant', async () => {
    const key = await issueKey((await login('slumpa')).cookie, '/merchant', ['products:read', 'orders:read'])
    const { products } = await (await api(key, '/products')).json()
    expect(products.length).toBe(9)
    expect(products.every((p: { tenantId: string }) => p.tenantId === 'slumpa')).toBe(true)
    expect((await api(key, '/orders/WH-2001')).status).toBe(404)
    expect((await api(key, `/products/${SKVALP}`)).status).toBe(404)
    expect((await api(key, '/orders/SL-1001')).status).toBe(200)
  })

  test('scopes are enforced', async () => {
    const key = await issueKey((await login('wonkhem')).cookie, '/merchant', ['products:read'])
    expect((await api(key, '/orders')).status).toBe(403)
    expect((await api(key, `/products/${SKVALP}`, { method: 'PATCH', body: JSON.stringify({ stock: 1 }) })).status).toBe(403)
  })

  test('stock update stays inside the tenant', async () => {
    const key = await issueKey((await login('wonkhem')).cookie, '/merchant', ['products:write'])
    const patch = (id: string) => api(key, `/products/${id}`, { method: 'PATCH', body: JSON.stringify({ stock: 3 }) })
    expect((await patch(SKVALP)).status).toBe(200)
    expect((await patch(KLOMPA)).status).toBe(404)
  })

  test('revoked key is rejected', async () => {
    const { cookie } = await login('fotterhus')
    const key = await issueKey(cookie, '/merchant', ['products:read'])
    expect((await api(key, '/products')).status).toBe(200)
    const page = await (await as(cookie).get('/merchant')).text()
    const ids = [...page.matchAll(/keys\/([\w-]+)\/revoke/g)].map((m) => m[1])
    for (const id of ids) await as(cookie).post(`/merchant/keys/${id}/revoke`)
    expect((await api(key, '/products')).status).toBe(401)
  })
})
