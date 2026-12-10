import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { roomDevPlugin } from './server/devPlugin'

export default defineConfig({
  plugins: [react(), roomDevPlugin()],
  server: {
    port: 5290,
  },
})
