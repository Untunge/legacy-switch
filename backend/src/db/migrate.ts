import { existsSync, readdirSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import type { Client } from '@libsql/client';
import { client as defaultClient } from './index.js';
import logger from '../lib/logger.js';

/**
 * SQLite/libsql migrations applied at startup.
 *
 * PostgreSQL is intentionally not claimed here: the schema and every
 * service use the SQLite dialect through @libsql/client. Supporting
 * PostgreSQL would require a second schema/migration set and a data
 * migration, so it remains a documented limitation rather than a
 * configuration switch.
 */

const TRACKING_TABLE = '__legacy_switch_migrations';

function findMigrationsDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    // Source tree (tsx/vitest) and the copied dist tree (npm run build
    // copies src/db/migrations next to dist/db/migrate.js).
    join(here, 'migrations'),
    // Built tree without the copy step: backend/dist/db -> backend/src.
    join(here, '..', '..', 'src', 'db', 'migrations'),
    join(process.cwd(), 'src', 'db', 'migrations'),
    join(process.cwd(), 'backend', 'src', 'db', 'migrations'),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }

  throw new Error(
    `Database migrations directory not found (looked in: ${candidates.join(', ')})`
  );
}

function isAlreadyAppliedError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /already exists|duplicate column name/i.test(message);
}

/**
 * Apply every pending migration in filename order and record it.
 *
 * Existing deployments created before startup migrations have the
 * tables but no tracking rows. CREATE TABLE / ADD COLUMN statements
 * that fail only because the object already exists are treated as
 * the baseline for that migration; every other error aborts startup
 * so the server never runs against a half-migrated schema silently.
 */
export async function applyMigrations(
  client: Client = defaultClient
): Promise<string[]> {
  const migrationsDir = findMigrationsDir();
  const files = readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  await client.execute(
    `CREATE TABLE IF NOT EXISTS ${TRACKING_TABLE} (` +
      'name text PRIMARY KEY NOT NULL, applied_at integer NOT NULL)'
  );

  const tracked = await client.execute(`SELECT name FROM ${TRACKING_TABLE}`);
  const applied = new Set(tracked.rows.map((row) => String(row.name)));
  const newlyApplied: string[] = [];

  for (const file of files) {
    if (applied.has(file)) continue;

    const sql = readFileSync(join(migrationsDir, file), 'utf-8');
    for (const statement of sql.split('--> statement-breakpoint')) {
      const trimmed = statement.trim();
      if (!trimmed) continue;
      try {
        await client.execute(trimmed);
      } catch (err) {
        if (!isAlreadyAppliedError(err)) {
          throw new Error(
            `Migration ${file} failed: ${
              err instanceof Error ? err.message : String(err)
            }`
          );
        }
      }
    }

    await client.execute({
      sql: `INSERT OR IGNORE INTO ${TRACKING_TABLE} (name, applied_at) VALUES (?, ?)`,
      args: [file, Date.now()],
    });
    newlyApplied.push(file);
  }

  if (newlyApplied.length > 0) {
    logger.info({ migrations: newlyApplied }, 'Database migrations applied');
  }

  return newlyApplied;
}
