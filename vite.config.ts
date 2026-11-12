import { defineConfig } from 'vite'
import devServer from '@hono/vite-dev-server'

// Deps are inlined so the Lambda zip needs no node_modules; Web Functions loads index.js.
export default defineConfig({
  plugins: [devServer({ entry: 'src/app.tsx' })],
  build: {
    ssr: 'src/server.ts',
    outDir: 'dist',
    target: 'node24',
    rollupOptions: { output: { entryFileNames: 'index.js' } },
  },
  ssr: { noExternal: true },
})
