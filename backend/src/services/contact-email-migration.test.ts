import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { testDbReady } from '../test-setup.js';
import { client, db } from '../db/index.js';
import { applyMigrations } from '../db/migrate.js';
import { capsules, emailQueue, users } from '../db/schema.js';
import { generateId } from '../lib/crypto-utils.js';
import { env } from '../lib/env.js';
import {
  addContact,
  listContacts,
  releaseToContacts,
} from './contact-service.js';
import { processEmailQueue } from './email-service.js';

describe('Wrapped contact passphrase, email config, migrations', () => {
  const userId = generateId();
  const capsuleId = generateId();
  const wrapped = `${'ab'.repeat(32)}:${'cd'.repeat(12)}:${'ef'.repeat(16)}`;

  beforeAll(async () => {
    await testDbReady;
    await db.insert(users).values({
      id: userId,
      email: `contact-test-${userId.slice(0, 8)}@test.local`,
      passwordHash: 'x',
      createdAt: new Date(),
    });
    await db.insert(capsules).values({
      id: capsuleId,
      userId,
      title: 'Wrapped contact capsule',
      encryptedContent: 'aa:bb:cc',
      contentHash: 'a'.repeat(64),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  });

  afterAll(async () => {
    await db.delete(users).where(eq(users.id, userId));
  });

  it('stores the wrapped passphrase but never lists secret fields', async () => {
    await addContact(
      userId,
      capsuleId,
      'wrapped@example.com',
      'Wrapped',
      'contact-passphrase-1',
      wrapped
    );

    const listed = await listContacts(userId, capsuleId);
    expect(listed).toHaveLength(1);
    expect(listed[0].email).toBe('wrapped@example.com');
    expect(listed[0]).not.toHaveProperty('passphraseHash');
    expect(listed[0]).not.toHaveProperty('releaseTokenHash');
    expect(listed[0]).not.toHaveProperty('wrappedCapsulePassphrase');
  });

  it('builds release email links from APP_URL', async () => {
    await releaseToContacts(capsuleId);
    const queued = await db
      .select()
      .from(emailQueue)
      .where(eq(emailQueue.toEmail, 'wrapped@example.com'));
    expect(queued.length).toBeGreaterThan(0);
    const body = queued[0].bodyData as { releaseUrl: string };
    expect(body.releaseUrl.startsWith(`${env.APP_URL}/releases/`)).toBe(true);
    expect(body.releaseUrl).not.toContain('legacy-switch.local');
  });

  it('leaves email queued instead of fake-sending without an API key', async () => {
    const originalKey = env.RESEND_API_KEY;
    const originalDemo = env.DEMO_MODE;
    env.RESEND_API_KEY = undefined;
    env.DEMO_MODE = false;
    try {
      await processEmailQueue();
    } finally {
      env.RESEND_API_KEY = originalKey;
      env.DEMO_MODE = originalDemo;
    }

    const queued = await db
      .select()
      .from(emailQueue)
      .where(eq(emailQueue.toEmail, 'wrapped@example.com'));
    expect(queued[0].sentAt).toBeNull();
    expect(queued[0].retryCount).toBe(0);
  });

  it('applies startup migrations idempotently', async () => {
    await expect(applyMigrations()).resolves.toEqual([]);
    const columns = await client.execute('PRAGMA table_info(contacts)');
    expect(columns.rows.map((row) => row.name)).toContain(
      'wrapped_capsule_passphrase'
    );
    const tracked = await client.execute(
      'SELECT name FROM __legacy_switch_migrations ORDER BY name'
    );
    expect(tracked.rows.map((row) => row.name)).toContain(
      '0002_wrapped_contact_passphrase.sql'
    );
  });
});
