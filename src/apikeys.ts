import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createMiddleware } from 'hono/factory'
import type { Store } from './store.ts'
import { SCOPES, type ApiKey, type Scope } from './types.ts'

const KEY_PREFIX = 'hfk_'

// Unsalted SHA-256 is enough: keys carry 256 bits of entropy, so there is nothing to brute-force.
const hashKey = (secret: string) => createHash('sha256').update(secret).digest('hex')

export function issueApiKey(tenantId: string, label: string, scopes: Scope[], createdBy: string) {
  const secret = KEY_PREFIX + randomBytes(32).toString('base64url')
  const key: ApiKey = {
    tenantId,
    id: randomUUID(),
    label,
    prefix: secret.slice(0, 10),
    hash: hashKey(secret),
    scopes,
    createdAt: new Date().toISOString(),
    createdBy,
  }
  return { key, secret }
}

export const isScope = (s: string): s is Scope => (SCOPES as readonly string[]).includes(s)

export type ApiEnv = { Variables: { apiKey: ApiKey } }

export const requireApiKey = (store: Store) =>
  createMiddleware<ApiEnv>(async (c, next) => {
    const secret = c.req.header('authorization')?.match(/^Bearer (hfk_\S+)$/)?.[1]
    const key = secret && (await store.findApiKeyByHash(hashKey(secret)))
    if (!key || key.revokedAt) return c.json({ error: 'unauthorized' }, 401)
    c.set('apiKey', key)
    await store.touchApiKey(key.tenantId, key.id)
    await next()
  })

export const requireScope = (scope: Scope) =>
  createMiddleware<ApiEnv>(async (c, next) => {
    if (!c.var.apiKey.scopes.includes(scope)) return c.json({ error: 'forbidden', missingScope: scope }, 403)
    await next()
  })
