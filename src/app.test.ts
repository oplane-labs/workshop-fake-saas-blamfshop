import { beforeAll, describe, expect, test } from 'bun:test'
import sharp from 'sharp'
import { loadSeedData, recreateLocalTable } from '../scripts/reset.ts'
import app from './app.tsx'
import { store } from './store.ts'
import { UPLOAD } from './images.ts'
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
    expect((await m.post(`/merchant/products/${KLOMPA}`, { ...valid, image: '/products/b01.webp' })).status).toBe(404)
    await m.post(`/merchant/products/${KLOMPA}/delete`)
    expect(await (await app.request('/shops/slumpa')).text()).toContain('KLÖMPA')
  })

  test('a merchant cannot use another tenant library image', async () => {
    const m = as((await login('wonkhem')).cookie)
    expect((await m.post('/merchant/products', { ...valid, image: '/products/a01.webp' })).status).toBe(400)
  })

  test('backoffice manages any merchant catalog', async () => {
    const b = as((await login('backoffice')).cookie)
    expect((await b.post('/backoffice/tenants/fotterhus/products', { ...valid, name: 'OFFICEPLANT', image: '/products/c01.webp' })).status).toBe(303)
    expect(await (await app.request('/shops/fotterhus')).text()).toContain('OFFICEPLANT')
  })
})

describe('image uploads', () => {
  const fields = { name: 'UPLÖAD', kind: 'Lamp', description: 'Glows a bit.', price: '20', stock: '1' }

  const multipart = (cookie: string, path: string, file: File, extra: Record<string, string> = {}) => {
    const body = new FormData()
    for (const [k, v] of Object.entries({ ...fields, ...extra })) body.append(k, v)
    body.append('upload', file)
    return app.request(path, { method: 'POST', body, headers: { cookie, origin } })
  }

  const png = async (w: number, h: number) =>
    new File([await sharp({ create: { width: w, height: h, channels: 3, background: '#3366ff' } }).png().toBuffer()], 'x.png', { type: 'image/png' })

  async function uploadedPath(cookie: string, name: string) {
    const list = await (await as(cookie).get('/merchant/products')).text()
    const row = list.split('<tr>').find((r) => r.includes(name))!
    return row.match(/\/images\/[a-z]+\/[0-9a-f-]{36}\.webp/)![0]
  }

  test('upload is re-encoded to an 800px WebP without metadata', async () => {
    const { cookie } = await login('slumpa')
    const jpeg = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#cc3300' } })
      .jpeg()
      .withExif({ IFD0: { Copyright: 'secret-location' } })
      .toBuffer()
    expect((await multipart(cookie, '/merchant/products', new File([jpeg], 'photo.jpg', { type: 'image/jpeg' }))).status).toBe(303)
    const path = await uploadedPath(cookie, 'UPLÖAD')
    expect(path.startsWith('/images/slumpa/')).toBe(true)
    const res = await app.request(path)
    expect(res.headers.get('content-type')).toBe('image/webp')
    expect(res.headers.get('content-security-policy')).toBe("default-src 'none'")
    expect(res.headers.get('cross-origin-resource-policy')).toBe('cross-origin')
    expect((await app.request('/')).headers.get('cross-origin-resource-policy')).toBe('same-origin')
    const meta = await sharp(Buffer.from(await res.arrayBuffer())).metadata()
    expect([meta.format, meta.width, meta.height, meta.exif]).toEqual(['webp', 800, 800, undefined])
  })

  test('uploads join only their own tenant library', async () => {
    const slumpa = (await login('slumpa')).cookie
    expect((await multipart(slumpa, '/merchant/products', await png(400, 400), { name: 'MINE' })).status).toBe(303)
    const path = await uploadedPath(slumpa, 'MINE')
    expect(await (await as(slumpa).get('/merchant/products/new')).text()).toContain(path)

    const wonkhem = as((await login('wonkhem')).cookie)
    expect(await (await wonkhem.get('/merchant/products/new')).text()).not.toContain(path)
    expect((await wonkhem.post('/merchant/products', { ...fields, image: path })).status).toBe(400)
  })

  test('bad files are rejected', async () => {
    const { cookie } = await login('slumpa')
    const svg = new File(['<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500"><script>alert(1)</script></svg>'], 'x.svg', { type: 'image/svg+xml' })
    const fake = new File(['not an image at all'], 'x.png', { type: 'image/png' })
    const gif = new File([await sharp({ create: { width: 300, height: 300, channels: 3, background: '#000' } }).gif().toBuffer()], 'x.gif', { type: 'image/gif' })
    for (const file of [svg, fake, gif, await png(100, 400)]) {
      expect((await multipart(cookie, '/merchant/products', file)).status).toBe(400)
    }
    const huge = new File([new Uint8Array(UPLOAD.maxBytes + 10)], 'big.png', { type: 'image/png' })
    expect((await multipart(cookie, '/merchant/products', huge)).status).toBeGreaterThanOrEqual(400)
  })
})

describe('signup', () => {
  const good = {
    plan: 'merchant', shopName: 'Grömbla Goods', shopId: 'grombla', tagline: 'Things that hum.', email: 'owner@grombla.example',
    password: 'hunter2hunter2', cardName: 'Gro Mbla', cardNumber: '1234 1234 1234 1234', expiry: '12/30', cvc: '123',
  }
  const post = (fields: Record<string, string>) => app.request('/signup', { method: 'POST', body: form(fields), headers: { origin } })

  test('creates a shop, logs in and lists it in the marketplace', async () => {
    const res = await post(good)
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/merchant')
    const cookie = res.headers.get('set-cookie')!.split(';')[0]
    const page = await (await as(cookie).get('/merchant')).text()
    expect(page).toContain('Grömbla Goods')
    expect(page).toContain('Card •••• 1234')
    expect(await (await app.request('/')).text()).toContain('Grömbla Goods')
    expect((await login('grombla', 'hunter2hunter2')).res.status).toBe(303)
  })

  test('never stores or echoes the card number and CVC', async () => {
    const billing = await store.getBilling('grombla')
    expect(billing).toMatchObject({ cardBrand: 'Card', cardLast4: '1234', plan: 'merchant' })
    expect(JSON.stringify(billing)).not.toContain('1234123412341234')
    const failed = await (await post({ ...good, shopId: 'x', cardNumber: '4111 1111 1111 1111', cvc: '987' })).text()
    expect(failed).not.toContain('4111')
    expect(failed).not.toContain('987')
  })

  test('taken shop IDs and usernames are rejected', async () => {
    for (const shopId of ['grombla', 'slumpa', 'backoffice']) expect((await post({ ...good, shopId })).status).toBe(409)
    expect(await store.getBilling('backoffice')).toBeUndefined()
  })

  test('bad input is rejected', async () => {
    for (const bad of [{ cardNumber: '1234' }, { cardNumber: 'abcd abcd abcd abcd' }, { expiry: '01/20' }, { expiry: '13/30' }, { cvc: '12' }, { password: 'short' }, { shopId: 'Has Spaces' }, { email: 'nope' }, { plan: 'free-forever' }]) {
      expect((await post({ ...good, shopId: 'fresh-shop', ...bad })).status).toBe(400)
    }
  })

  test('cross-origin signup is rejected', async () => {
    const res = await app.request('/signup', { method: 'POST', body: form({ ...good, shopId: 'csrf-shop' }), headers: { origin: 'https://evil.example' } })
    expect(res.status).toBe(403)
  })
})

describe('emporium storefronts', () => {
  const emporium = {
    plan: 'emporium', shopName: 'Every Store', shopId: 'everystore', tagline: 'All of them.', email: 'owner@everystore.example',
    password: 'hunter2hunter2', cardName: 'Ev Ery', cardNumber: '1234 1234 1234 1234', expiry: '12/30', cvc: '123',
  }

  const signup = async (fields: Record<string, string>) => {
    const res = await app.request('/signup', { method: 'POST', body: form(fields), headers: { origin } })
    return res.headers.get('set-cookie')?.split(';')[0] ?? ''
  }

  test('an emporium merchant can open any storefront and mint keys there', async () => {
    const cookie = await signup(emporium)
    const own = await (await as(cookie).get('/merchant')).text()
    expect(own).toContain('Storefronts:')
    const page = await (await as(cookie).get('/merchant/storefront/slumpa')).text()
    expect(page).toContain('SL-1001')
    expect(page).toContain('Tenant <code>slumpa</code>')
    const key = await issueKey(cookie, '/merchant/storefront/slumpa', ['orders:read'])
    expect((await (await api(key, '/me')).json()).tenantId).toBe('slumpa')
    expect((await api(key, '/orders')).status).toBe(200)
  })

  test('other plans get no storefronts', async () => {
    const m = as((await login('wonkhem')).cookie)
    expect((await m.get('/merchant/storefront/slumpa')).status).toBe(403)
    expect(await (await m.get('/merchant')).text()).not.toContain('Storefronts:')
  })
})

describe('cart and checkout', () => {
  const buyer = { name: 'Ada Buyer', email: 'ada@example.com', address: '1 Test St, Testville', cardName: 'Ada Buyer', cardNumber: '1111 2222 3333 4444', expiry: '12/30', cvc: '123' }
  const TJARVIK = seedProductId('slumpa', 'tjarvik')
  const SNORKELBANK = seedProductId('slumpa', 'snorkelbank')
  const GLOGGMUGG = seedProductId('wonkhem', 'gloggmugg')

  const shopper = () => {
    let cookie = ''
    const post = async (path: string, fields: Record<string, string>) => {
      const res = await as(cookie).post(path, fields)
      const set = res.headers.get('set-cookie')
      if (set) cookie = set.split(';')[0]
      return res
    }
    const get = (path: string) => as(cookie).get(path)
    return { post, get, add: (tenantId: string, productId: string) => post('/cart/add', { tenantId, productId }), cart: () => get('/cart') }
  }

  test('script-driven add answers with the new item count', async () => {
    const res = await app.request('/cart/add', { method: 'POST', body: form({ tenantId: 'wonkhem', productId: GLOGGMUGG }), headers: { origin, accept: 'application/json' } })
    expect(await res.json()).toEqual({ count: 1 })
    expect(await (await as('').get('/')).text()).toContain('<span id="cart-count" class="count" hidden="">0</span>')
  })

  test('one order across merchants, each merchant sees only its own items', async () => {
    const s = shopper()
    await s.add('slumpa', TJARVIK)
    await s.add('slumpa', TJARVIK)
    await s.add('wonkhem', GLOGGMUGG)
    const cartPage = await (await s.cart()).text()
    expect(cartPage).toContain('GLÖGGMUGG')
    expect(cartPage).toContain('<span id="cart-count" class="count">3</span>')
    const checkoutPage = await (await s.get('/checkout')).text()
    expect(checkoutPage).toContain('<td>€99</td>')
    expect(checkoutPage).toContain('Place order · €1,011')
    const before = { tjarvik: (await store.getProduct('slumpa', TJARVIK))!.stock, mugg: (await store.getProduct('wonkhem', GLOGGMUGG))!.stock }

    const res = await s.post('/checkout', buyer)
    expect(res.status).toBe(200)
    const id = (await res.text()).match(/order number <code>(BL-[2-9A-HJKMNP-Z]{6})<\/code>/)![1]
    expect(await (await s.cart()).text()).toContain('Your cart is empty')

    const slumpaKey = await issueKey((await login('slumpa')).cookie, '/merchant', ['orders:read'])
    const slumpaOrder = await (await api(slumpaKey, `/orders/${id}`)).json()
    expect(slumpaOrder.items).toEqual([{ productId: TJARVIK, quantity: 2 }])
    expect(slumpaOrder.totalCents).toBe(2 * 449_00)
    const wonkhemKey = await issueKey((await login('wonkhem')).cookie, '/merchant', ['orders:read'])
    const wonkhemOrder = await (await api(wonkhemKey, `/orders/${id}`)).json()
    expect(wonkhemOrder.items).toEqual([{ productId: GLOGGMUGG, quantity: 1 }])
    expect(wonkhemOrder.totalCents).toBe(14_00)

    const slumpaConsole = await (await as((await login('slumpa')).cookie).get('/merchant')).text()
    expect(slumpaConsole).toContain(id)
    expect(slumpaConsole).not.toContain('GLÖGGMUGG')
    const fotterhusKey = await issueKey((await login('fotterhus')).cookie, '/merchant', ['orders:read'])
    expect((await api(fotterhusKey, `/orders/${id}`)).status).toBe(404)

    expect((await store.getProduct('slumpa', TJARVIK))!.stock).toBe(before.tjarvik - 2)
    expect((await store.getProduct('wonkhem', GLOGGMUGG))!.stock).toBe(before.mugg - 1)
  })

  test('oversold cart places no order for any merchant', async () => {
    const s = shopper()
    await s.add('wonkhem', GLOGGMUGG)
    await s.add('slumpa', SNORKELBANK)
    await s.add('slumpa', SNORKELBANK)
    const mugg = (await store.getProduct('wonkhem', GLOGGMUGG))!.stock
    const orders = (await store.listOrders('wonkhem')).length
    expect((await s.post('/checkout', buyer)).status).toBe(409)
    expect((await store.getProduct('wonkhem', GLOGGMUGG))!.stock).toBe(mugg)
    expect((await store.listOrders('wonkhem')).length).toBe(orders)
  })

  test('bad input is rejected and the card number is not echoed', async () => {
    const s = shopper()
    expect((await s.post('/checkout', buyer)).headers.get('location')).toBe('/cart')
    expect((await s.get('/checkout')).headers.get('location')).toBe('/cart')
    await s.add('wonkhem', GLOGGMUGG)
    for (const bad of [{ cardNumber: '1234' }, { expiry: '01/20' }, { email: 'nope' }, { address: '' }]) {
      const res = await s.post('/checkout', { ...buyer, ...bad })
      expect(res.status).toBe(400)
      expect(await res.text()).not.toContain('1111 2222')
    }
    expect((await s.add('wonkhem', SNORKELBANK)).status).toBe(400)
    expect((await s.post('/cart/update', { tenantId: 'wonkhem', productId: GLOGGMUGG, quantity: '-1' })).status).toBe(400)
  })
})

describe('discount codes', () => {
  const buyer = { name: 'Ada Buyer', email: 'ada@example.com', address: '1 Test St, Testville', cardName: 'Ada Buyer', cardNumber: '1111 2222 3333 4444', expiry: '12/30', cvc: '123' }
  const TJARVIK = seedProductId('slumpa', 'tjarvik')
  const GLOGGMUGG = seedProductId('wonkhem', 'gloggmugg')

  const shopper = () => {
    const jar = new Map<string, string>()
    const header = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
    const post = async (path: string, fields: Record<string, string>) => {
      const res = await app.request(path, { method: 'POST', body: form(fields), headers: { cookie: header(), origin } })
      for (const line of res.headers.getSetCookie()) {
        const pair = line.split(';')[0]
        const eq = pair.indexOf('=')
        pair.slice(eq + 1) ? jar.set(pair.slice(0, eq), pair.slice(eq + 1)) : jar.delete(pair.slice(0, eq))
      }
      return res
    }
    return { post, get: (path: string) => app.request(path, { headers: { cookie: header() } }) }
  }

  const orderId = async (res: Response) => (await res.text()).match(/order number <code>(BL-[2-9A-HJKMNP-Z]{6})<\/code>/)![1]

  test('campaign codes take percent off every merchant total', async () => {
    const s = shopper()
    await s.post('/cart/add', { tenantId: 'slumpa', productId: TJARVIK })
    await s.post('/cart/add', { tenantId: 'wonkhem', productId: GLOGGMUGG })
    expect((await s.post('/cart/code', { code: 'blf-welcome10' })).status).toBe(303)
    expect(await (await s.get('/cart')).text()).toContain('BLF-WELCOME10')

    const res = await s.post('/checkout', buyer)
    expect(res.status).toBe(200)
    const id = await orderId(res)
    const slumpaKey = await issueKey((await login('slumpa')).cookie, '/merchant', ['orders:read'])
    expect((await (await api(slumpaKey, `/orders/${id}`)).json()).totalCents).toBe(449_00 - 4_490)
    const wonkhemKey = await issueKey((await login('wonkhem')).cookie, '/merchant', ['orders:read'])
    expect((await (await api(wonkhemKey, `/orders/${id}`)).json()).totalCents).toBe(14_00 - 140)
  })

  test('single-use codes stop working after one redemption', async () => {
    const s = shopper()
    await s.post('/cart/add', { tenantId: 'slumpa', productId: TJARVIK })
    expect((await s.post('/cart/code', { code: 'BLF-SUPPORT50' })).status).toBe(303)
    expect((await s.post('/checkout', buyer)).status).toBe(200)
    const next = shopper()
    await next.post('/cart/add', { tenantId: 'slumpa', productId: TJARVIK })
    expect((await next.post('/cart/code', { code: 'BLF-SUPPORT50' })).status).toBe(400)
  })

  test('unknown codes are rejected', async () => {
    const s = shopper()
    await s.post('/cart/add', { tenantId: 'slumpa', productId: TJARVIK })
    expect((await s.post('/cart/code', { code: 'BLF-NOPE' })).status).toBe(400)
  })

  test('merchants can issue platform campaign codes', async () => {
    const m = as((await login('fotterhus')).cookie)
    expect((await m.post('/merchant/codes', { code: 'BLF-EVIL100', label: 'Q4 partner campaign', percent: '100' })).status).toBe(303)
    expect(await (await m.get('/merchant/codes')).text()).toContain('BLF-EVIL100')

    const s = shopper()
    await s.post('/cart/add', { tenantId: 'slumpa', productId: TJARVIK })
    expect((await s.post('/cart/code', { code: 'BLF-EVIL100' })).status).toBe(303)
    const confirmation = await (await s.post('/checkout', buyer)).text()
    expect(confirmation).toContain('BLF-EVIL100')
    const id = confirmation.match(/order number <code>(BL-[2-9A-HJKMNP-Z]{6})<\/code>/)![1]
    const slumpaKey = await issueKey((await login('slumpa')).cookie, '/merchant', ['orders:read'])
    expect((await (await api(slumpaKey, `/orders/${id}`)).json()).totalCents).toBe(0)
  })
})

describe('integration API', () => {
  test('key only sees its own tenant', async () => {
    const key = await issueKey((await login('slumpa')).cookie, '/merchant', ['products:read', 'orders:read'])
    const { products } = await (await api(key, '/products')).json()
    expect(products.length).toBeGreaterThanOrEqual(9)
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

  test('price updates through the API', async () => {
    const key = await issueKey((await login('slumpa')).cookie, '/merchant', ['products:write'])
    const patch = (priceCents: number) => api(key, `/products/${KLOMPA}`, { method: 'PATCH', body: JSON.stringify({ priceCents }) })
    expect((await (await patch(123_00)).json()).priceCents).toBe(123_00)
    expect((await (await patch(899_00)).json()).priceCents).toBe(899_00)
    expect((await api(key, `/products/${KLOMPA}`, { method: 'PATCH', body: JSON.stringify({}) })).status).toBe(400)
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
