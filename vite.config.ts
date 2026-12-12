import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { roomDevPlugin } from './server/devPlugin'

export default defineConfig({
  plugins: [react(), roomDevPlugin()],
  server: {
    port: 5290,
    proxy: {
      '/live-ws': {
        target: 'wss://generativelanguage.googleapis.com',
        ws: true,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/live-ws/, ''),
      },
    },
  },
})
