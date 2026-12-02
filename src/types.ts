import type { PlanId } from './plans.ts'

export type Tenant = {
  id: string
  name: string
  tagline: string
}

// Merchants act only on their own tenant; backoffice operates across all tenants.
export type Account =
  | { username: string; role: 'merchant'; tenantId: string; passwordHash: string }
  | { username: string; role: 'backoffice'; passwordHash: string }

// Card details never reach storage: only what a payment provider would hand back after tokenizing.
export type Billing = {
  tenantId: string
  plan: PlanId
  cardBrand: string
  cardLast4: string
  email: string
  createdAt: string
}

export type Product = {
  tenantId: string
  id: string
  name: string
  kind: string
  description: string
  image: string
  priceCents: number
  stock: number
}

export type Order = {
  tenantId: string
  id: string
  createdAt: string
  buyer: { name: string; email: string; address: string }
  items: { productId: string; quantity: number }[]
  totalCents: number
}

export const SCOPES = ['products:read', 'products:write', 'orders:read'] as const
export type Scope = (typeof SCOPES)[number]

export type ApiKey = {
  tenantId: string
  id: string
  label: string
  prefix: string
  hash: string
  scopes: Scope[]
  createdAt: string
  createdBy: string
  revokedAt?: string
  lastUsedAt?: string
}

// Campaign codes are platform-wide: Blämfshöp marketing and support issue them, not an individual shop.
export type Discount = {
  code: string
  percent: number
  label: string
  maxUses?: number
  used: number
  createdAt: string
  createdBy: string
}
