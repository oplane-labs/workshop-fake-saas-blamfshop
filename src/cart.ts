import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { isLocal } from './config.ts'
import type { Discount, Product } from './types.ts'

const COOKIE = 'blf_cart'
export const MAX_LINES = 20
export const MAX_QUANTITY = 99
export const SHIPPING_CENTS = 99_00

export type CartEntry = { tenantId: string; productId: string; quantity: number }
export type CartLine = { product: Product; shop: string; quantity: number }

// The buyer controls this cookie, so it only names products; prices and stock always come from the store.
export function readCart(c: Context): CartEntry[] {
  let raw: unknown
  try {
    raw = JSON.parse(getCookie(c, COOKIE) ?? '[]')
  } catch {
    return []
  }
  if (!Array.isArray(raw)) return []
  const entries = new Map<string, CartEntry>()
  for (const [tenantId, productId, quantity] of raw.slice(0, MAX_LINES).filter(Array.isArray)) {
    if (typeof tenantId !== 'string' || typeof productId !== 'string') continue
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) continue
    entries.set(`${tenantId}/${productId}`, { tenantId, productId, quantity })
  }
  return [...entries.values()]
}

export const writeCart = (c: Context, entries: CartEntry[]) =>
  setCookie(c, COOKIE, JSON.stringify(entries.map((e) => [e.tenantId, e.productId, e.quantity])), {
    httpOnly: true,
    secure: !isLocal,
    sameSite: 'Lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60,
  })

export const clearCart = (c: Context) => deleteCookie(c, COOKIE, { path: '/', secure: !isLocal })

export const itemCount = (entries: { quantity: number }[]) => entries.reduce((sum, e) => sum + e.quantity, 0)

export const cartTotal = (lines: CartLine[]) => lines.reduce((sum, l) => sum + l.product.priceCents * l.quantity, 0)

export const discountCents = (lines: CartLine[], discount?: Discount) =>
  discount ? Math.round(cartTotal(lines) * discount.percent / 100) : 0

const CODE_COOKIE = 'blf_discount'

export const readDiscountCode = (c: Context) => getCookie(c, CODE_COOKIE)?.toUpperCase()
export const setDiscountCode = (c: Context, code: string) =>
  setCookie(c, CODE_COOKIE, code, { httpOnly: true, secure: !isLocal, sameSite: 'Lax', path: '/', maxAge: 7 * 24 * 60 * 60 })
export const clearDiscountCode = (c: Context) => deleteCookie(c, CODE_COOKIE, { path: '/', secure: !isLocal })
