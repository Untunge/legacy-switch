import { defineConfig } from 'vitest/config';

/**
 * Backend test configuration (Tasks 58-61).
 * Each test file runs against its own in-memory database (see
 * src/test-setup.ts), but files run sequentially in a single worker
 * because the audit hash chain suites depend on ordered writes.
 */
export default defineConfig({
  test: {
    setupFiles: ['./src/test-setup.ts'],
    poolOptions: {
      threads: {
        singleThread: true,
      },
    },
  },
});

