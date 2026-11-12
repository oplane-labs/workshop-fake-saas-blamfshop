import { createMiddleware } from 'hono/factory'
import { isLocal } from './config.ts'

export type AdminEnv = { Variables: { adminUser: string } }

export const requireAdmin = createMiddleware<AdminEnv>(async (c, next) => {
  if (!isLocal) return c.text('Admin login is not configured', 503)
  c.set('adminUser', 'local-dev')
  await next()
})
