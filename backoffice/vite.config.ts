/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// El backend sirve el build en /admin (un solo servidor en el local). En desarrollo, el servidor de Vite hace proxy de
// /api hacia la API (BACKOFFICE_API, por defecto http://127.0.0.1:8000).
const api = process.env.BACKOFFICE_API ?? 'http://127.0.0.1:8000'
const puerto = Number(process.env.BACKOFFICE_PORT ?? 5173)

export default defineConfig({
  base: '/admin/',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: puerto,
    strictPort: true,
    host: '127.0.0.1',
    proxy: { '/api': { target: api, changeOrigin: true } },
  },
  preview: { port: 4173, host: '127.0.0.1', proxy: { '/api': { target: api, changeOrigin: true } } },
  build: { outDir: 'dist', sourcemap: false },
  test: { environment: 'jsdom', include: ['src/**/*.test.ts', 'src/**/*.test.tsx'], globals: false },
})
