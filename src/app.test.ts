import { expect, test } from 'bun:test'
import app from './app.tsx'

const origin = 'http://localhost'

async function issueKey(tenantId: string, scopes: string[]) {
  const body = new URLSearchParams({ label: 'test' })
  scopes.forEach((s) => body.append('scopes', s))
  const res = await app.request(`/admin/tenants/${tenantId}/keys`, { method: 'POST', body, headers: { origin } })
  expect(res.status).toBe(200)
  return (await res.text()).match(/hfk_[\w-]+/)![0]
}

const get = (path: string, key: string) => app.request(path, { headers: { authorization: `Bearer ${key}` } })

test('key only sees its own tenant', async () => {
  const key = await issueKey('gloomhaven-antiques', ['products:read', 'orders:read'])
  const { products } = await (await get('/api/v1/products', key)).json()
  expect(products.length).toBeGreaterThan(0)
  expect(products.every((p: { tenantId: string }) => p.tenantId === 'gloomhaven-antiques')).toBe(true)
  expect((await get('/api/v1/orders/o-2001', key)).status).toBe(404)
  expect((await get('/api/v1/products/p-rocking-chair', key)).status).toBe(404)
})

test('scopes are enforced', async () => {
  const key = await issueKey('creaking-floorboards', ['products:read'])
  expect((await get('/api/v1/orders', key)).status).toBe(403)
  const patch = await app.request('/api/v1/products/p-rocking-chair', {
    method: 'PATCH',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ stock: 1 }),
  })
  expect(patch.status).toBe(403)
})

test('revoked key is rejected', async () => {
  const key = await issueKey('ektoplasm-flatpack', ['products:read'])
  expect((await get('/api/v1/products', key)).status).toBe(200)
  const page = await (await app.request('/admin/tenants/ektoplasm-flatpack')).text()
  const keyId = page.match(/keys\/([\w-]+)\/revoke/)![1]
  await app.request(`/admin/tenants/ektoplasm-flatpack/keys/${keyId}/revoke`, { method: 'POST', headers: { origin } })
  expect((await get('/api/v1/products', key)).status).toBe(401)
})

test('cross-origin admin form post is rejected', async () => {
  const res = await app.request('/admin/tenants/gloomhaven-antiques/keys', {
    method: 'POST',
    body: new URLSearchParams({ label: 'evil', scopes: 'orders:read' }),
    headers: { origin: 'https://evil.example' },
  })
  expect(res.status).toBe(403)
})
