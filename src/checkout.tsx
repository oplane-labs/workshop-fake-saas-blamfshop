import { randomInt } from 'node:crypto'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { csrf } from 'hono/csrf'
import { cartTotal, clearCart, clearDiscountCode, discountCents, itemCount, MAX_LINES, MAX_QUANTITY, readCart, readDiscountCode, setDiscountCode, SHIPPING_CENTS, writeCart, type CartEntry, type CartLine } from './cart.ts'
import { checkCard, isEmail } from './payment.ts'
import { store } from './store.ts'
import type { Discount, Order } from './types.ts'
import { CartPage, CheckoutPage, OrderPlacedPage, type CheckoutValues } from './views.tsx'

async function loadCart(c: Context): Promise<CartLine[]> {
  const entries = readCart(c)
  const [tenants, products] = await Promise.all([store.listTenants(), Promise.all(entries.map((e) => store.getProduct(e.tenantId, e.productId)))])
  const shops = new Map(tenants.map((t) => [t.id, t.name]))
  return entries.flatMap((e, i) => {
    const product = products[i]
    return product ? [{ product, shop: shops.get(product.tenantId) ?? product.tenantId, quantity: e.quantity }] : []
  })
}

// The cookie only names a code; the store re-validates it and the checkout redeems it atomically.
async function loadDiscount(c: Context): Promise<Discount | undefined> {
  const code = readDiscountCode(c)
  const discount = code ? await store.getDiscount(code) : undefined
  return discount && discount.used < (discount.maxUses ?? Infinity) ? discount : undefined
}
// No 0/O or 1/I/L, so the number survives being read out over the phone.
const ID_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'

const orderId = () => `BL-${Array.from({ length: 6 }, () => ID_ALPHABET[randomInt(ID_ALPHABET.length)]).join('')}`

const euros =(cents: number) => `€${cents / 100}`

const smallBody = bodyLimit({ maxSize: 64 * 1024 })

export const checkout = new Hono()
  .use(csrf())
  .use(async (c, next) => {
    await next()
    c.header('Cache-Control', 'no-store')
  })
  .get('/cart', async (c) => c.html(<CartPage lines={await loadCart(c)} discount={await loadDiscount(c)} />))
  .post('/cart/code', smallBody, async (c) => {
    const code = String((await c.req.parseBody()).code ?? '').trim().toUpperCase()
    if (!code) {
      clearDiscountCode(c)
      return c.redirect('/cart', 303)
    }
    const discount = await store.getDiscount(code)
    if (!discount || discount.used >= (discount.maxUses ?? Infinity)) return c.text('Unknown discount code.', 400)
    setDiscountCode(c, discount.code)
    return c.redirect('/cart', 303)
  })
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
    // cart.js asks for JSON so the shopper stays on the page; a plain form post lands on the cart.
    if (c.req.header('accept')?.includes('application/json')) return c.json({ count: itemCount(entries) })
    return c.redirect('/cart', 303)
  })
  .post('/cart/update', smallBody, async (c) => {
    const form = await c.req.parseBody()
    const quantity = Number(String(form.quantity ?? '').trim() || NaN)
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_QUANTITY) return c.text(`Quantity must be a whole number from 0 to ${MAX_QUANTITY}.`, 400)
    const matches = (e: CartEntry) => e.tenantId === form.tenantId && e.productId === form.productId
    writeCart(c, readCart(c).map((e) => (matches(e) ? { ...e, quantity } : e)).filter((e) => e.quantity > 0))
    return c.redirect('/cart', 303)
  })
  .get('/checkout', async (c) => {
    const lines = await loadCart(c)
    return lines.length ? c.html(<CheckoutPage lines={lines} discount={await loadDiscount(c)} />) : c.redirect('/cart', 303)
  })
  .post('/checkout', smallBody, async (c) => {
    const lines = await loadCart(c)
    if (!lines.length) return c.redirect('/cart', 303)
    const discount = await loadDiscount(c)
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
    const errors = [
      !values.name || values.name.length > 80 ? 'Enter your name, max 80 characters.' : '',
      !isEmail(values.email) ? 'Enter a valid email address.' : '',
      !values.address || values.address.length > 200 ? 'Enter a shipping address, max 200 characters.' : '',
      !values.cardName || values.cardName.length > 80 ? 'Enter the name on the card.' : '',
      ...checkCard(text('cardNumber').replace(/[\s-]/g, ''), values.expiry, text('cvc')),
    ].filter(Boolean)
    if (errors.length) return c.html(<CheckoutPage lines={lines} discount={discount} values={values} errors={errors} />, 400)
    if (readDiscountCode(c) && !discount) {
      return c.html(<CheckoutPage lines={lines} values={values} errors={['That discount code is no longer available. Remove it from your cart and try again.']} />, 409)
    }

    const id = orderId()
    const createdAt = new Date().toISOString()
    const buyer = { name: values.name, email: values.email, address: values.address }
    // Same order ID under every merchant, but each merchant's copy holds only its own items and total.
    // Shipping is Blämfshöp's, so it stays out of merchant totals, and so does the discount.
    const orders: Order[] = [...Map.groupBy(lines, (l) => l.product.tenantId)].map(([tenantId, group]) => {
      const total = cartTotal(group)
      return {
        tenantId,
        id,
        createdAt,
        buyer,
        items: group.map((l) => ({ productId: l.product.id, quantity: l.quantity })),
        totalCents: total - (discount ? Math.round(total * discount.percent / 100) : 0),
      }
    })
    if (!(await store.placeOrder(orders, discount))) {
      return c.html(<CheckoutPage lines={lines} discount={discount} values={values} errors={['Some items no longer have enough stock, or the discount code ran out. Update your cart and try again.']} />, 409)
    }

    clearCart(c)
    clearDiscountCode(c)
    // Mock email: nothing is sent, the message only goes to the log.
    console.log(JSON.stringify({
      mockEmail: {
        to: buyer.email,
        subject: `Your Blämfshöp order ${id}`,
        body: [
          ...lines.map((l) => `${l.quantity}× ${l.product.name} from ${l.shop}`),
          ...(discount ? [`Discount (${discount.code}, ${discount.percent}%): -${euros(discountCents(lines, discount))}`] : []),
          `Shipping: ${euros(SHIPPING_CENTS)}`,
          `Total: ${euros(cartTotal(lines) - discountCents(lines, discount) + SHIPPING_CENTS)}`,
        ].join('\n'),
      },
    }))
    return c.html(<OrderPlacedPage id={id} email={buyer.email} lines={lines} discount={discount} />)
  })
