export type Tenant = {
  id: string
  name: string
  tagline: string
}

export type Product = {
  tenantId: string
  id: string
  name: string
  description: string
  curse: string
  hauntLevel: 1 | 2 | 3 | 4 | 5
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
