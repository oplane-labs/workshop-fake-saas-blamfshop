import { randomUUID } from 'node:crypto'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { csrf } from 'hono/csrf'
import { isLocal } from './config.ts'
import { checkCard, isEmail } from './payment.ts'
import { store } from './store.ts'
import type { Order } from './types.ts'
import { CartPage, cartTotal, OrderPlacedPage, type CartLine, type CheckoutValues } from './views.tsx'

const COOKIE = 'blf_cart'
const MAX_LINES = 20
const MAX_QUANTITY = 99

type Entry = { tenantId: string; productId: string; quantity: number }

// The buyer controls this cookie, so it only names products; prices and stock always come from the store.
function readCart(c: Context): Entry[] {
  let raw: unknown
  try {
    raw = JSON.parse(getCookie(c, COOKIE) ?? '[]')
  } catch {
    return []
  }
  if (!Array.isArray(raw)) return []
  const entries = new Map<string, Entry>()
  for (const [tenantId, productId, quantity] of raw.slice(0, MAX_LINES).filter(Array.isArray)) {
    if (typeof tenantId !== 'string' || typeof productId !== 'string') continue
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) continue
    entries.set(`${tenantId}/${productId}`, { tenantId, productId, quantity })
  }
  return [...entries.values()]
}

const writeCart = (c: Context, entries: Entry[]) =>
  setCookie(c, COOKIE, JSON.stringify(entries.map((e) => [e.tenantId, e.productId, e.quantity])), {
    httpOnly: true,
    secure: !isLocal,
    sameSite: 'Lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60,
  })

async function loadCart(c: Context): Promise<CartLine[]> {
  const entries = readCart(c)
  const [tenants, products] = await Promise.all([store.listTenants(), Promise.all(entries.map((e) => store.getProduct(e.tenantId, e.productId)))])
  const shops = new Map(tenants.map((t) => [t.id, t.name]))
  return entries.flatMap((e, i) => {
    const product = products[i]
    return product ? [{ product, shop: shops.get(product.tenantId) ?? product.tenantId, quantity: e.quantity }] : []
  })
}

const smallBody = bodyLimit({ maxSize: 64 * 1024 })

export const cart = new Hono()
  .use(csrf())
  .use(async (c, next) => {
    await next()
    c.header('Cache-Control', 'no-store')
  })
  .get('/cart', async (c) => c.html(<CartPage lines={await loadCart(c)} />))
  .post('/cart/add', smallBody, async (c) => {
    const form = await c.req.parseBody()
    const tenantId = String(form.tenantId ?? '')
    const productId = String(form.productId ?? '')
    if (!(await store.getProduct(tenantId, productId))) return c.text('Unknown product', 400)
    const entries = readCart(c)
    const existing = entries.find((e) => e.tenantId === tenantId && e.productId === productId)
    if (existing) existing.quantity = Math.min(existing.quantity + 1, MAX_QUANTITY)
    else if (entries.length >= MAX_LINES) return c.text(`A cart holds at most ${MAX_LINES} different items.`, 400)
    else entries.push({ tenantId, productId, quantity: 1 })
    writeCart(c, entries)
    return c.redirect('/cart', 303)
  })
  .post('/cart/update', smallBody, async (c) => {
    const form = await c.req.parseBody()
    const quantity = Number(String(form.quantity ?? '').trim() || NaN)
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_QUANTITY) return c.text(`Quantity must be a whole number from 0 to ${MAX_QUANTITY}.`, 400)
    const matches = (e: Entry) => e.tenantId === form.tenantId && e.productId === form.productId
    writeCart(c, readCart(c).map((e) => (matches(e) ? { ...e, quantity } : e)).filter((e) => e.quantity > 0))
    return c.redirect('/cart', 303)
  })
  .post('/checkout', smallBody, async (c) => {
    const form = await c.req.parseBody()
    const text = (k: string) => String(form[k] ?? '').trim()
    // Card number and CVC are deliberately left out so they are never echoed back into the page.
    const values: Required<CheckoutValues> = {
      name: text('name'),
      email: text('email').toLowerCase(),
      address: text('address'),
      cardName: text('cardName'),
      expiry: text('expiry'),
    }
    const lines = await loadCart(c)
    const errors = [
      !lines.length ? 'Your cart is empty.' : '',
      !values.name || values.name.length > 80 ? 'Enter your name, max 80 characters.' : '',
      !isEmail(values.email) ? 'Enter a valid email address.' : '',
      !values.address || values.address.length > 200 ? 'Enter a shipping address, max 200 characters.' : '',
      !values.cardName || values.cardName.length > 80 ? 'Enter the name on the card.' : '',
      ...checkCard(text('cardNumber').replace(/[\s-]/g, ''), values.expiry, text('cvc')),
    ].filter(Boolean)
    if (errors.length) return c.html(<CartPage lines={lines} values={values} errors={errors} />, 400)

    const id = randomUUID()
    const createdAt = new Date().toISOString()
    const buyer = { name: values.name, email: values.email, address: values.address }
    // Same order ID under every merchant, but each merchant's copy holds only its own items and total.
    const orders: Order[] = [...Map.groupBy(lines, (l) => l.product.tenantId)].map(([tenantId, group]) => ({
      tenantId,
      id,
      createdAt,
      buyer,
      items: group.map((l) => ({ productId: l.product.id, quantity: l.quantity })),
      totalCents: cartTotal(group),
    }))
    if (!(await store.placeOrder(orders))) {
      return c.html(<CartPage lines={lines} values={values} errors={['Some items no longer have enough stock. Check the quantities and try again.']} />, 409)
    }

    deleteCookie(c, COOKIE, { path: '/', secure: !isLocal })
    // Mock email: nothing is sent, the message only goes to the log.
    console.log(JSON.stringify({
      mockEmail: {
        to: buyer.email,
        subject: `Your Blämfshöp order ${id}`,
        body: [...lines.map((l) => `${l.quantity}× ${l.product.name} from ${l.shop}`), `Total: €${cartTotal(lines) / 100}`].join('\n'),
      },
    }))
    return c.html(<OrderPlacedPage id={id} email={buyer.email} lines={lines} />)
  })
