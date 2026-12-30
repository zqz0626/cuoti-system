import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

const proxyTarget = process.env.CUOTI_DEV_PROXY || 'http://127.0.0.1:8787'

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: '/app/',
  plugins: [vue()],
  build: {
    outDir: fileURLToPath(new URL('../public/app', import.meta.url)),
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5174,
    strictPort: false,
    proxy: {
      '/api': { target: proxyTarget, changeOrigin: false },
      '/login': { target: proxyTarget, changeOrigin: false },
      '/logout': { target: proxyTarget, changeOrigin: false },
      '/styles.css': { target: proxyTarget, changeOrigin: false },
      '/icons': { target: proxyTarget, changeOrigin: false },
      '/manifest.webmanifest': { target: proxyTarget, changeOrigin: false },
    },
  },
})
