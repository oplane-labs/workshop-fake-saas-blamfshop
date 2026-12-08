import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { csrf } from 'hono/csrf'
import { hashPassword, startSession } from './auth.ts'
import { cardBrand, checkCard, isEmail } from './payment.ts'
import { isPlan } from './plans.ts'
import { store } from './store.ts'
import { SignupPage, type SignupValues } from './views.tsx'

export const signup = new Hono()
  .use(csrf())
  .use(async (c, next) => {
    await next()
    c.header('Cache-Control', 'no-store')
  })
  .get('/signup', (c) => {
    const plan = c.req.query('plan') ?? 'merchant'
    return c.html(<SignupPage values={{ plan: isPlan(plan) ? plan : 'merchant' }} />)
  })
  .post('/signup', bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
    const form = await c.req.parseBody()
    const text = (k: string) => String(form[k] ?? '').trim()
    // Card number and CVC are deliberately left out so they are never echoed back into the page.
    const values: Required<SignupValues> = {
      plan: text('plan'),
      shopName: text('shopName'),
      shopId: text('shopId').toLowerCase(),
      tagline: text('tagline'),
      email: text('email').toLowerCase(),
      cardName: text('cardName'),
      expiry: text('expiry'),
    }
    const cardNumber = text('cardNumber').replace(/[\s-]/g, '')
    const password = String(form.password ?? '')

    const errors = [
      !isPlan(values.plan) ? 'Pick a plan.' : '',
      values.shopName.length < 2 || values.shopName.length > 40 ? 'Shop name must be 2 to 40 characters.' : '',
      !/^[a-z0-9-]{3,30}$/.test(values.shopId) ? 'Shop ID must be 3 to 30 characters: a-z, 0-9 and dashes.' : '',
      values.tagline.length > 80 ? 'Tagline is max 80 characters.' : '',
      !isEmail(values.email) ? 'Enter a valid email address.' : '',
      password.length < 8 || password.length > 128 ? 'Password must be 8 to 128 characters.' : '',
      !values.cardName || values.cardName.length > 80 ? 'Enter the name on the card.' : '',
      ...checkCard(cardNumber, values.expiry, text('cvc')),
    ].filter(Boolean)
    if (errors.length || !isPlan(values.plan)) return c.html(<SignupPage values={values} errors={errors} />, 400)

    const created = await store.createShop(
      { id: values.shopId, name: values.shopName, tagline: values.tagline || 'A brand new shop on Blämfshöp.', owner: values.shopId },
      { username: values.shopId, role: 'merchant', tenantId: values.shopId, passwordHash: await hashPassword(password) },
      { tenantId: values.shopId, plan: values.plan, cardBrand: cardBrand(cardNumber), cardLast4: cardNumber.slice(-4), email: values.email, createdAt: new Date().toISOString() },
    )
    if (!created) return c.html(<SignupPage values={values} errors={['That shop ID is taken. Try another one.']} />, 409)

    await startSession(c, values.shopId)
    return c.redirect('/merchant', 303)
  })
