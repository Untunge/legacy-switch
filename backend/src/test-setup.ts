import { readFileSync, readdirSync } from 'fs';
import { unlinkSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

/**
 * Per-test-file setup (Tasks 58-61).
 *
 * - Every test file gets a fresh throwaway SQLite database in the OS
 *   temp dir: suites no longer contend for a lock on the shared dev
 *   database (SQLITE_BUSY) and can never pollute real data. This
 *   libsql version does not accept ':memory:', so a temp file is used
 *   and unlinked on process exit.
 * - DEMO_MODE is forced off so timer durations use the real
 *   intervals (day/week/month) the state machine tests assert on.
 *
 * dotenv does not override variables that are already set, so these
 * values win over backend/.env.local.
 */
const TEST_DB = join(
  tmpdir(),
  `legacy-switch-test-${process.pid}-${Date.now()}-${(
    Math.random() * 1e9
  ).toFixed(0)}.db`
);
process.env.DATABASE_URL = `file:${TEST_DB}`;
process.env.DEMO_MODE = 'false';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'test-secret-not-for-production';
process.env.LOG_LEVEL = 'error';

process.on('exit', () => {
  try {
    unlinkSync(TEST_DB);
  } catch {
    /* already gone */
  }
});

/**
 * Apply the Drizzle migrations to the temp database the app's shared
 * db client is connected to. Must be awaited (directly or via the
 * exported `testDbReady` promise) before any service writes.
 */
export async function initTestDatabase(): Promise<void> {
  const { client } = await import('./db/index.js');

  const migrationsDir = join(
    dirname(fileURLToPath(import.meta.url)),
    'db/migrations'
  );
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const sql = readFileSync(join(migrationsDir, file), 'utf-8');
    for (const stmt of sql.split('--> statement-breakpoint')) {
      const trimmed = stmt.trim();
      if (trimmed) await client.execute(trimmed);
    }
  }
}

// Started eagerly: setupFiles complete before the test module is
// imported, but the promise can be awaited from tests for safety.
export const testDbReady = initTestDatabase();
