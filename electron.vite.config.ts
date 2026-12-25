import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: {
    build: { rollupOptions: { external: ['playwright-core', 'node:sqlite'] } }
  },
  preload: {
    // Sandboxed preload scripts must be CommonJS.
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: 'index.cjs' } } }
  },
  renderer: {
    plugins: [
      react(),
      tailwindcss(),
      {
        // Production only: the dev server needs inline scripts for hot reload.
        name: 'content-security-policy',
        apply: 'build' as const,
        transformIndexHtml: () => [{
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:" },
          injectTo: 'head-prepend' as const
        }]
      }
    ]
  }
})
