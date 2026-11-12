import { beforeAll, expect, test } from 'bun:test'
import { loadSeedData, recreateLocalTable } from '../scripts/seed.ts'
import app from './app.tsx'

const origin = 'http://localhost'

beforeAll(async () => {
  await recreateLocalTable()
  await loadSeedData()
})

async function issueKey(tenantId: string, scopes: string[]) {
  const body = new URLSearchParams({ label: 'test' })
  scopes.forEach((s) => body.append('scopes', s))
  const res = await app.request(`/admin/tenants/${tenantId}/keys`, { method: 'POST', body, headers: { origin } })
  expect(res.status).toBe(200)
  return (await res.text()).match(/blf_[\w-]+/)![0]
}

const get = (path: string, key: string) => app.request(path, { headers: { authorization: `Bearer ${key}` } })

test('pages render', async () => {
  for (const path of ['/', '/shops/fotterhus', '/admin', '/admin/tenants/slumpa']) {
    expect((await app.request(path)).status).toBe(200)
  }
})

test('key only sees its own tenant', async () => {
  const key = await issueKey('slumpa', ['products:read', 'orders:read'])
  const { products } = await (await get('/api/v1/products', key)).json()
  expect(products.length).toBe(9)
  expect(products.every((p: { tenantId: string }) => p.tenantId === 'slumpa')).toBe(true)
  expect((await get('/api/v1/orders/WH-2001', key)).status).toBe(404)
  expect((await get('/api/v1/products/skvalp', key)).status).toBe(404)
  expect((await get('/api/v1/orders/SL-1001', key)).status).toBe(200)
})

test('scopes are enforced', async () => {
  const key = await issueKey('wonkhem', ['products:read'])
  expect((await get('/api/v1/orders', key)).status).toBe(403)
  const patch = await app.request('/api/v1/products/skvalp', {
    method: 'PATCH',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ stock: 1 }),
  })
  expect(patch.status).toBe(403)
})

test('stock update stays inside the tenant', async () => {
  const key = await issueKey('wonkhem', ['products:write'])
  const patch = (id: string) =>
    app.request(`/api/v1/products/${id}`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ stock: 3 }),
    })
  expect((await patch('skvalp')).status).toBe(200)
  expect((await patch('klompa')).status).toBe(404)
})

test('revoked key is rejected', async () => {
  const key = await issueKey('fotterhus', ['products:read'])
  expect((await get('/api/v1/products', key)).status).toBe(200)
  const page = await (await app.request('/admin/tenants/fotterhus')).text()
  const keyId = page.match(/keys\/([\w-]+)\/revoke/)![1]
  await app.request(`/admin/tenants/fotterhus/keys/${keyId}/revoke`, { method: 'POST', headers: { origin } })
  expect((await get('/api/v1/products', key)).status).toBe(401)
})

test('cross-origin admin form post is rejected', async () => {
  const res = await app.request('/admin/tenants/slumpa/keys', {
    method: 'POST',
    body: new URLSearchParams({ label: 'evil', scopes: 'orders:read' }),
    headers: { origin: 'https://evil.example' },
  })
  expect(res.status).toBe(403)
})
