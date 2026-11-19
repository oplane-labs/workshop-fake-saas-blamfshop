import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import app from './app.tsx'

// In dev Vite serves public/; in the bundle the copied public/ sits next to index.js.
const assets = serveStatic({ root: import.meta.dirname, onFound: (_, c) => c.header('Cache-Control', 'public, max-age=86400') })
const root = new Hono()
  .use('/products/*', assets)
  .use('/fonts/*', assets)
  .use('/js/*', assets)
  .route('/', app)

// Web Functions probes exactly this address for readiness; there is no PORT variable.
const [hostname, port] = (process.env.AWS_LAMBDA_HTTP_ENDPOINT ?? '127.0.0.1:3000').split(':')

serve({ fetch: root.fetch, hostname, port: Number(port) }, (info) => console.log(`listening on ${info.address}:${info.port}`))
