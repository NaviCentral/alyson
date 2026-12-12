import { defineConfig } from 'vitest/config'

// Smoke tests that call Claude through the subscription login, run by hand only:
//   npx vitest run --config vitest.smoke.config.mts
// They draw on the owner's usage limits, so `npm test` and CI never run them.
export default defineConfig({
  test: {
    include: ['src/**/*.smoke.ts'],
    testTimeout: 600_000
  }
})
