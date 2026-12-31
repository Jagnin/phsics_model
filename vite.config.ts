import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { physicsApi } from './server/plugin.ts'

export default defineConfig({
  plugins: [react(), physicsApi()],
  server: { host: '127.0.0.1', port: 5173, cors: false },
  preview: { host: '127.0.0.1', cors: false },
  build: {
    chunkSizeWarningLimit: 850,
    rolldownOptions: {
      output: {
        codeSplitting: { groups: [{ name: 'katex', test: /[\\/]node_modules[\\/]katex[\\/]/ }] },
      },
    },
  },
})
