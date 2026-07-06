import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  base: './',          // relative asset paths so it works under /app/
  plugins: [react()],
  build: {
    outDir: 'build',
  },
})