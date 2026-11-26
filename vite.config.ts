import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins: [react()],
  test: { include: ['**/*.{test,spec}.{ts,tsx}'], exclude: ['node_modules/**','dist/**','tests/e2e/**','e2e/**'] }
})
