import { defineConfig } from 'vitest/config';

/**
 * Backend test configuration (Tasks 58-61).
 * Each test file runs against its own in-memory database (see
 * src/test-setup.ts), but files run sequentially in a single worker
 * because the audit hash chain suites depend on ordered writes.
 */
export default defineConfig({
  test: {
    // bcrypt cost-12 demo/contact flows can exceed Vitest's 5s
    // default on constrained CI/VM CPUs; assertions are unchanged.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    setupFiles: ['./src/test-setup.ts'],
    poolOptions: {
      threads: {
        singleThread: true,
      },
    },
  },
});

