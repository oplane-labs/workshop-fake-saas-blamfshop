import { serve } from '@hono/node-server'
import app from './app.tsx'

// Web Functions probes exactly this address for readiness; there is no PORT variable.
const [hostname, port] = (process.env.AWS_LAMBDA_HTTP_ENDPOINT ?? '127.0.0.1:3000').split(':')

serve({ fetch: app.fetch, hostname, port: Number(port) }, (info) => console.log(`listening on ${info.address}:${info.port}`))
