import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'node',
    // Vault tests derive Argon2id keys; on slow CI runners (Windows) they near the 5 s default.
    testTimeout: 30_000,
  },
})
