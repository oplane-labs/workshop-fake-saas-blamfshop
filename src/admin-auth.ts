import { createMiddleware } from 'hono/factory'

export type AdminEnv = { Variables: { adminUser: string } }

// Fail closed: only an explicit APP_ENV=local skips the IdP.
const isLocal = process.env.APP_ENV === 'local'

export const requireAdmin = createMiddleware<AdminEnv>(async (c, next) => {
  if (!isLocal) return c.text('Admin login is not configured', 503)
  c.set('adminUser', 'local-dev')
  await next()
})
