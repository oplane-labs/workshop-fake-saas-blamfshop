import { defineConfig } from 'vite'
import devServer from '@hono/vite-dev-server'

export default defineConfig(({ command }) => ({
  plugins: [devServer({ entry: 'src/app.tsx' })],
  build: {
    ssr: 'src/server.ts',
    outDir: 'dist',
    target: 'node24',
    copyPublicDir: true,
    rollupOptions: { output: { entryFileNames: 'index.js' } },
  },
  // Inline deps in the build so the Lambda zip carries node_modules only for sharp,
  // which is native (libvips) and cannot be bundled.
  // Dev keeps them external because Vite's module runner cannot evaluate CJS deps.
  ssr: command === 'build' ? { noExternal: true, external: ['sharp'] } : {},
}))
