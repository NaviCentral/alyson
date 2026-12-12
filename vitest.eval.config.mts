import { defineConfig } from 'vitest/config'

// The phrase test calls Claude, so it has its own config that npm test and CI never load.
export default defineConfig({
  test: {
    include: ['src/**/*.eval.ts'],
    testTimeout: 30 * 60_000
  }
})
