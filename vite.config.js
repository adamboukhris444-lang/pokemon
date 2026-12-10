import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '::', // IPv4 et IPv6 : « localhost » marche dans tous les navigateurs
    port: 5173,
  },
})
