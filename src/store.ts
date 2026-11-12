import * as seed from './seed-data.ts'
import type { ApiKey, Order, Product, Tenant } from './types.ts'

export interface Store {
  listTenants(): Promise<Tenant[]>
  getTenant(tenantId: string): Promise<Tenant | undefined>
  listProducts(tenantId: string): Promise<Product[]>
  getProduct(tenantId: string, productId: string): Promise<Product | undefined>
  setStock(tenantId: string, productId: string, stock: number): Promise<Product | undefined>
  listOrders(tenantId: string): Promise<Order[]>
  getOrder(tenantId: string, orderId: string): Promise<Order | undefined>
  putApiKey(key: ApiKey): Promise<void>
  listApiKeys(tenantId: string): Promise<ApiKey[]>
  revokeApiKey(tenantId: string, keyId: string): Promise<void>
  findApiKeyByHash(hash: string): Promise<ApiKey | undefined>
  touchApiKey(tenantId: string, keyId: string): Promise<void>
}

export function memoryStore(): Store {
  const tenants = structuredClone(seed.tenants)
  const products = structuredClone(seed.products)
  const orders = structuredClone(seed.orders)
  const keys: ApiKey[] = []
  const findKey = (tenantId: string, id: string) => keys.find((k) => k.tenantId === tenantId && k.id === id)

  return {
    listTenants: async () => tenants,
    getTenant: async (tenantId) => tenants.find((t) => t.id === tenantId),
    listProducts: async (tenantId) => products.filter((p) => p.tenantId === tenantId),
    getProduct: async (tenantId, id) => products.find((p) => p.tenantId === tenantId && p.id === id),
    async setStock(tenantId, id, stock) {
      const p = products.find((p) => p.tenantId === tenantId && p.id === id)
      if (p) p.stock = stock
      return p
    },
    listOrders: async (tenantId) => orders.filter((o) => o.tenantId === tenantId),
    getOrder: async (tenantId, id) => orders.find((o) => o.tenantId === tenantId && o.id === id),
    putApiKey: async (key) => void keys.push(key),
    listApiKeys: async (tenantId) => keys.filter((k) => k.tenantId === tenantId),
    async revokeApiKey(tenantId, id) {
      const k = findKey(tenantId, id)
      if (k && !k.revokedAt) k.revokedAt = new Date().toISOString()
    },
    findApiKeyByHash: async (hash) => keys.find((k) => k.hash === hash),
    async touchApiKey(tenantId, id) {
      const k = findKey(tenantId, id)
      if (k) k.lastUsedAt = new Date().toISOString()
    },
  }
}
