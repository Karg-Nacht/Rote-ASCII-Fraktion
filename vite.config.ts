import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  base: './',
  optimizeDeps: { include: ['gifenc'] },
  plugins: [react(), tailwindcss(), {
    name: 'vite-development-csp',
    apply: 'serve',
    transformIndexHtml: html => html.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'"),
  }],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
})
