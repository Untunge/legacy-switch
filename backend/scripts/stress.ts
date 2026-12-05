/**
 * Task 62 / 71: Local performance and stress harness.
 *
 * Runs against a throwaway SQLite database in the OS temp dir:
 *   1. Seeds 10,000 capsules with expired ACTIVE timers and runs one
 *      timer-job sweep (ACTIVE -> GRACE_PERIOD + T-7 warnings + audit).
 *   2. Runs the release sweep (GRACE_PERIOD -> RELEASED).
 *   3. Drives concurrent HTTP traffic through the full middleware
 *      stack (1000 parallel /health requests + failed logins).
 *   4. Measures PBKDF2 (100k iterations) + AES-GCM key derivation time.
 *
 * Usage: npx tsx scripts/stress.ts [nCapsules]
 */
import { mkdtempSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

const N_CAPSULES = parseInt(process.argv[2] || '10000', 10);

const dir = mkdtempSync(join(tmpdir(), 'legacy-stress-'));
process.env.DATABASE_URL = `file:${join(dir, 'stress.db')}`;
process.env.DEMO_MODE = 'false';
process.env.JWT_SECRET = 'stress-secret';
process.env.LOG_LEVEL = 'error';
process.env.NODE_ENV = 'production';

const { client } = await import('../src/db/index.js');
const { db } = await import('../src/db/index.js');
const { capsules, timers, users } = await import('../src/db/schema.js');
const { generateId } = await import('../src/lib/crypto-utils.js');
const { runTimerJobs } = await import('../src/services/timer-service.js');
const { processEmailQueue } = await import('../src/services/email-service.js');
const { createApp } = await import('../src/app.js');
const { applyMigrations } = await import('../src/db/migrate.js');
const { generateJWT } = await import('../src/services/auth-service.js');

// Apply startup migrations exactly as production does
await applyMigrations();

async function bulkInsert(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  table: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rows: any[],
  batchSize = 500
) {
  for (let i = 0; i < rows.length; i += batchSize) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await db.insert(table).values(rows.slice(i, i + batchSize) as any);
  }
}

// Seed one user + N capsules with expired ACTIVE timers
const userId = generateId();
await db.insert(users).values({
  id: userId,
  email: `stress-${Date.now()}@test.local`,
  passwordHash: 'not-a-real-hash',
  createdAt: new Date(),
});

const capsuleRows: Array<Record<string, unknown>> = [];
const timerRows: Array<Record<string, unknown>> = [];
const now = Date.now();
for (let i = 0; i < N_CAPSULES; i++) {
  const capsuleId = generateId();
  capsuleRows.push({
    id: capsuleId,
    userId,
    title: `Stress capsule ${i}`,
    encryptedContent: 'deadbeef'.repeat(64),
    contentHash: 'deadbeef',
    createdAt: new Date(now - 40 * 24 * 3600 * 1000),
    updatedAt: new Date(now - 40 * 24 * 3600 * 1000),
  });
  timerRows.push({
    id: generateId(),
    capsuleId,
    interval: 'week',
    lastCheckinAt: new Date(now - 10 * 24 * 3600 * 1000),
    nextReleaseAt: new Date(now - 3 * 24 * 3600 * 1000), // expired
    graceEndsAt: null,
    status: 'active',
    createdAt: new Date(now - 40 * 24 * 3600 * 1000),
  });
}
console.log(`Seeding ${N_CAPSULES} capsules + timers...`);
const seedStart = performance.now();
await bulkInsert(capsules, capsuleRows);
await bulkInsert(timers, timerRows);
console.log(`Seed took ${Math.round(performance.now() - seedStart)}ms`);

// Sweep 1: ACTIVE -> GRACE_PERIOD
const t1 = performance.now();
await runTimerJobs();
const sweep1 = Math.round(performance.now() - t1);
console.log(
  `Timer sweep (ACTIVE -> GRACE_PERIOD, ${N_CAPSULES} timers): ${sweep1}ms`
);

// Sweep 2: GRACE_PERIOD -> RELEASED (grace ends 7 days ago)
await db
  .update(timers)
  .set({ graceEndsAt: new Date(now - 7 * 24 * 3600 * 1000) });
const t2 = performance.now();
await runTimerJobs();
const sweep2 = Math.round(performance.now() - t2);
console.log(
  `Timer sweep (GRACE -> RELEASED, ${N_CAPSULES} timers): ${sweep2}ms`
);

// Email queue drain (demo off, no API key: messages stay queued,
// never fake-marked as sent; this measures the preflight path)
const t3 = performance.now();
await processEmailQueue();
console.log(`Email queue drain: ${Math.round(performance.now() - t3)}ms`);

// Concurrent HTTP through the full middleware stack
const app = createApp();
const CONCURRENCY = 1000;
const t4 = performance.now();
const requests = Array.from({ length: CONCURRENCY }, (_, i) =>
  app.request('/health').then((r) => {
    if (r.status !== 200) throw new Error(`health ${r.status} ${i}`);
  })
);
await Promise.all(requests);
const httpMs = performance.now() - t4;
console.log(
  `${CONCURRENCY} concurrent /health requests: ${Math.round(httpMs)}ms (${Math.round(
    CONCURRENCY / (httpMs / 1000)
  )} req/s)`
);

const loginReqs = Array.from({ length: 50 }, (_, i) =>
  app
    .request('/auth/login', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': `198.51.${Math.floor(i / 250)}.${(i % 250) + 1}`,
      },
      body: JSON.stringify({ email: 'x@example.com', password: 'wrong-12' }),
    })
    .then((r) => {
      if (r.status !== 401) throw new Error(`login ${r.status}`);
    })
);
await Promise.all(loginReqs);
console.log('50 concurrent failed logins (distinct IPs): all 401, not 5xx');

// Representative authenticated query timing (Task 71): a normal
// user with a few capsules, not the 10k-capsule stress user.
const queryUserId = generateId();
await db.insert(users).values({
  id: queryUserId,
  email: `query-${Date.now()}@test.local`,
  passwordHash: 'not-a-real-hash',
  createdAt: new Date(),
});
for (let i = 0; i < 3; i++) {
  const capsuleId = generateId();
  await db.insert(capsules).values({
    id: capsuleId,
    userId: queryUserId,
    title: `Query capsule ${i}`,
    encryptedContent: 'deadbeef'.repeat(16),
    contentHash: 'deadbeef',
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  await db.insert(timers).values({
    id: generateId(),
    capsuleId,
    interval: 'week',
    lastCheckinAt: new Date(),
    nextReleaseAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
    graceEndsAt: null,
    status: 'active',
    createdAt: new Date(),
  });
}
const queryToken = generateJWT(queryUserId, 'query@test.local');
const queryStart = performance.now();
const queryRes = await app.request('/capsules', {
  headers: { cookie: `session=${queryToken}` },
});
const capsuleListMs = performance.now() - queryStart;
if (queryRes.status !== 200) throw new Error(`capsule list ${queryRes.status}`);
console.log(
  `Authenticated capsule list (3 capsules): ${Math.round(capsuleListMs)}ms`
);

// PBKDF2 (100k iterations, SHA-256) + AES-GCM timing (Task 71)
const { webcrypto } = await import('node:crypto');
const t5 = performance.now();
const key = await webcrypto.subtle.importKey(
  'raw',
  new TextEncoder().encode('correct horse battery staple'),
  'PBKDF2',
  false,
  ['deriveKey']
);
await webcrypto.subtle.deriveKey(
  {
    name: 'PBKDF2',
    salt: webcrypto.getRandomValues(new Uint8Array(16)),
    iterations: 100000,
    hash: 'SHA-256',
  },
  key,
  { name: 'AES-GCM', length: 256 },
  false,
  ['encrypt', 'decrypt']
);
const pbkdf2Ms = performance.now() - t5;
console.log(
  `PBKDF2 100k iterations + AES-GCM key derivation: ${Math.round(pbkdf2Ms)}ms`
);

console.log('\nRESULTS SUMMARY');
console.log(
  JSON.stringify({
    sweep1,
    sweep2,
    httpMs: Math.round(httpMs),
    capsuleListMs: Math.round(capsuleListMs),
    pbkdf2Ms: Math.round(pbkdf2Ms),
    nCapsules: N_CAPSULES,
    concurrency: CONCURRENCY,
  })
);

await client.close();
process.exit(0);
