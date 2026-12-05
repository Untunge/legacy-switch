import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { testDbReady } from '../test-setup.js';
import { eq } from 'drizzle-orm';
import bcrypt from 'bcryptjs';
import { db } from '../db/index.js';
import { users, capsules, contacts, releaseLinks } from '../db/schema.js';
import {
  validateReleaseLink,
  confirmReleaseAccess,
} from './release-service.js';
import {
  generateId,
  generateRandomToken,
  hashToken,
} from '../lib/crypto-utils.js';
import { AppError } from '../types/errors.js';

/**
 * Task 61: Release link token validation tests
 * Design.md Property 3: one-time-use tokens, hashed server-side,
 * passphrase-verified, expiry- and lockout-protected.
 */
describe('ReleaseService token validation (Task 61)', () => {
  const userId = generateId();
  const capsuleId = generateId();
  const token = generateRandomToken();
  const tokenHash = hashToken(token);
  const passphrase = 'correct horse battery staple';
  const encryptedContent = `${'ab'.repeat(32)}:${'cd'.repeat(12)}:${'ef'.repeat(16)}`;
  const wrappedCapsulePassphrase = `${'12'.repeat(32)}:${'34'.repeat(12)}:${'56'.repeat(16)}`;

  // Second contact used for the lockout scenario
  const lockoutContactId = generateId();
  const lockoutToken = generateRandomToken();

  beforeAll(async () => {
    await testDbReady;
    await db.insert(users).values({
      id: userId,
      email: `release-test-${userId.slice(0, 8)}@test.local`,
      passwordHash: 'x',
      createdAt: new Date(),
    });
    await db.insert(capsules).values({
      id: capsuleId,
      userId,
      title: 'Release test capsule',
      encryptedContent,
      contentHash: 'a'.repeat(64),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Low bcrypt rounds: these tests exercise logic, not KDF cost
    const passphraseHash = await bcrypt.hash(passphrase, 4);

    await db.insert(contacts).values([
      {
        id: generateId() + 'a',
        capsuleId,
        email: 'trusted@example.com',
        name: 'Trusted',
        releaseTokenHash: hashToken(generateRandomToken()),
        releaseTokenExpiry: null,
        passphraseHash,
        wrappedCapsulePassphrase,
        released: false,
        releasedAt: null,
        createdAt: new Date(),
      },
      {
        id: lockoutContactId,
        capsuleId,
        email: 'lockout@example.com',
        name: 'Lockout',
        releaseTokenHash: hashToken(generateRandomToken()),
        releaseTokenExpiry: null,
        passphraseHash,
        released: false,
        releasedAt: null,
        createdAt: new Date(),
      },
    ]);

    const contactRows = await db
      .select()
      .from(contacts)
      .where(eq(contacts.capsuleId, capsuleId));
    const mainContact = contactRows.find(
      (c) => c.email === 'trusted@example.com'
    )!;

    await db.insert(releaseLinks).values([
      {
        id: generateId(),
        contactId: mainContact.id,
        capsuleId,
        token,
        tokenHash,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        viewedAt: null,
        viewCount: 0,
        createdAt: new Date(),
      },
      {
        id: generateId(),
        contactId: lockoutContactId,
        capsuleId,
        token: lockoutToken,
        tokenHash: hashToken(lockoutToken),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        viewedAt: null,
        viewCount: 0,
        createdAt: new Date(),
      },
    ]);
  });

  afterAll(async () => {
    await db.delete(users).where(eq(users.id, userId));
  });

  it('returns the capsule for a valid token and passphrase', async () => {
    const preview = await validateReleaseLink(capsuleId, token, passphrase);

    expect(preview.id).toBe(capsuleId);
    expect(preview.title).toBe('Release test capsule');
    expect(preview.encryptedContent).toBe(encryptedContent);
    expect(preview.wrappedCapsulePassphrase).toBe(wrappedCapsulePassphrase);
    expect(preview.releasedBy).toBe(userId);
  });

  it('rejects an unknown token', async () => {
    await expect(
      validateReleaseLink(capsuleId, generateRandomToken(), passphrase)
    ).rejects.toMatchObject({
      code: 'RELEASE_LINK_INVALID',
      statusCode: 404,
    });
  });

  it('rejects a token presented against the wrong capsule', async () => {
    await expect(
      validateReleaseLink(generateId(), token, passphrase)
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('rejects a wrong passphrase', async () => {
    await expect(
      validateReleaseLink(capsuleId, token, 'wrong passphrase')
    ).rejects.toMatchObject({
      code: 'RELEASE_LINK_INVALID',
      statusCode: 401,
    });
  });

  it('invalidates the token after first use (single-use property)', async () => {
    // Preview with the correct token once more, then confirm access
    await validateReleaseLink(capsuleId, token, passphrase);
    await confirmReleaseAccess(capsuleId, token);

    // The contact is now marked released; the token must be dead
    await expect(
      validateReleaseLink(capsuleId, token, passphrase)
    ).rejects.toMatchObject({
      code: 'RELEASE_LINK_INVALID',
      statusCode: 410,
    });
  });

  it('rejects an expired release link', async () => {
    const expiredToken = generateRandomToken();
    await db.insert(releaseLinks).values({
      id: generateId(),
      contactId: lockoutContactId,
      capsuleId,
      token: expiredToken,
      tokenHash: hashToken(expiredToken),
      expiresAt: new Date(Date.now() - 1000),
      viewedAt: null,
      viewCount: 0,
      createdAt: new Date(),
    });

    await expect(
      validateReleaseLink(capsuleId, expiredToken, passphrase)
    ).rejects.toMatchObject({
      code: 'RELEASE_LINK_EXPIRED',
      statusCode: 410,
    });
  });

  it('locks verification after repeated passphrase failures', async () => {
    // Exhaust the 10-attempt budget
    for (let i = 0; i < 10; i++) {
      await expect(
        validateReleaseLink(capsuleId, lockoutToken, 'nope')
      ).rejects.toBeInstanceOf(AppError);
    }

    // Even the CORRECT passphrase is now locked out
    await expect(
      validateReleaseLink(capsuleId, lockoutToken, passphrase)
    ).rejects.toMatchObject({ statusCode: 423 });
  });
});
