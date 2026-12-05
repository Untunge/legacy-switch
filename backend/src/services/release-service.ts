import bcrypt from 'bcryptjs';
import { db } from '../db/index.js';
import {
  releaseLinks,
  contacts,
  capsules,
  users,
  emailQueue,
} from '../db/schema.js';
import { eq, and } from 'drizzle-orm';
import { AppError, ErrorCodes } from '../types/errors.js';
import { generateId, hashToken } from '../lib/crypto-utils.js';
import { logEvent } from './audit-service.js';
import logger from '../lib/logger.js';

/**
 * Release service
 * Design.md: Release link validation, capsule access, one-time tokens
 */

const MAX_FAILED_ATTEMPTS = 10;
const LOCK_DURATION_MINUTES = 15;

/**
 * Task 17: Validate release link and get capsule preview
 * Design.md: Property 3 - Single-use tokens
 */
export async function validateReleaseLink(
  capsuleId: string,
  token: string,
  passphrase: string
): Promise<{
  id: string;
  title: string;
  releasedAt: Date | null;
  releasedBy: string;
  encryptedContent: string;
  wrappedCapsulePassphrase: string | null;
}> {
  // Hash token to look up in DB
  const tokenHash = hashToken(token);

  // Find release link
  const linkRow = await db
    .select()
    .from(releaseLinks)
    .where(
      and(
        eq(releaseLinks.capsuleId, capsuleId),
        eq(releaseLinks.tokenHash, tokenHash)
      )
    )
    .limit(1);

  if (linkRow.length === 0) {
    throw new AppError(
      ErrorCodes.RELEASE_LINK_INVALID,
      'Invalid or expired release link',
      404
    );
  }

  const link = linkRow[0];

  // Check if link expired
  if (link.expiresAt < new Date()) {
    throw new AppError(
      ErrorCodes.RELEASE_LINK_EXPIRED,
      'Release link has expired',
      410
    );
  }

  // Get contact and verify passphrase
  const contactRow = await db
    .select()
    .from(contacts)
    .where(eq(contacts.id, link.contactId))
    .limit(1);

  if (contactRow.length === 0) {
    throw new AppError(ErrorCodes.CONTACT_NOT_FOUND, 'Contact not found', 404);
  }

  const contact = contactRow[0];

  // Design.md Property 3: single-use tokens. Once the contact has
  // confirmed access (confirmReleaseAccess sets released=true), the
  // token must no longer open the capsule.
  if (contact.released) {
    throw new AppError(
      ErrorCodes.RELEASE_LINK_INVALID,
      'Release link has already been used',
      410
    );
  }

  // Task 42: Lock verification for 15 minutes after 10 consecutive
  // failed passphrase attempts
  if (contact.lockedUntil && contact.lockedUntil > new Date()) {
    throw new AppError(
      ErrorCodes.RELEASE_LINK_INVALID,
      'Too many failed passphrase attempts. Verification is locked. Try again later.',
      423
    );
  }

  // Verify passphrase with constant-time comparison (bcrypt)
  const passphraseMatch = await bcrypt.compare(
    passphrase,
    contact.passphraseHash
  );

  if (!passphraseMatch) {
    const failedAttempts = (contact.failedAttempts || 0) + 1;

    if (failedAttempts >= MAX_FAILED_ATTEMPTS) {
      await db
        .update(contacts)
        .set({
          failedAttempts,
          lockedUntil: new Date(Date.now() + LOCK_DURATION_MINUTES * 60 * 1000),
        })
        .where(eq(contacts.id, contact.id));

      throw new AppError(
        ErrorCodes.RELEASE_LINK_INVALID,
        'Too many failed passphrase attempts. Verification is locked for 15 minutes.',
        429
      );
    }

    await db
      .update(contacts)
      .set({ failedAttempts })
      .where(eq(contacts.id, contact.id));

    throw new AppError(
      ErrorCodes.RELEASE_LINK_INVALID,
      'Invalid passphrase',
      401
    );
  }

  // Task 42: Reset the failure counter on success
  if (contact.failedAttempts || contact.lockedUntil) {
    await db
      .update(contacts)
      .set({ failedAttempts: 0, lockedUntil: null })
      .where(eq(contacts.id, contact.id));
  }

  // Get capsule
  const capsuleRow = await db
    .select()
    .from(capsules)
    .where(eq(capsules.id, capsuleId))
    .limit(1);

  if (capsuleRow.length === 0) {
    throw new AppError(ErrorCodes.CAPSULE_NOT_FOUND, 'Capsule not found', 404);
  }

  const capsule = capsuleRow[0];

  logger.info(
    { capsuleId, contactEmail: contact.email },
    'Release link validated'
  );

  await logEvent({
    action: 'release_view',
    resourceType: 'release',
    resourceId: capsuleId,
    details: { contactId: contact.id, contactEmail: contact.email },
  });

  return {
    id: capsule.id,
    title: capsule.title,
    releasedAt: contact.releasedAt,
    releasedBy: capsule.userId,
    encryptedContent: capsule.encryptedContent,
    // Returned only after the one-time token and contact passphrase
    // have both verified. The browser unwraps it with the contact
    // passphrase; legacy contacts have null and use the capsule
    // passphrase directly.
    wrappedCapsulePassphrase: contact.wrappedCapsulePassphrase,
  };
}

/**
 * Task 18: Mark release link as used (one-time use)
 * Design.md: Property 3 - Tokens invalidated after first use
 */
export async function confirmReleaseAccess(
  capsuleId: string,
  token: string
): Promise<void> {
  // Hash token
  const tokenHash = hashToken(token);

  // Find release link
  const linkRow = await db
    .select()
    .from(releaseLinks)
    .where(
      and(
        eq(releaseLinks.capsuleId, capsuleId),
        eq(releaseLinks.tokenHash, tokenHash)
      )
    )
    .limit(1);

  if (linkRow.length === 0) {
    throw new AppError(
      ErrorCodes.RELEASE_LINK_INVALID,
      'Invalid release link',
      404
    );
  }

  const link = linkRow[0];

  // Update link: increment viewCount, set viewedAt
  await db
    .update(releaseLinks)
    .set({
      viewedAt: new Date(),
      viewCount: (link.viewCount || 0) + 1,
    })
    .where(eq(releaseLinks.id, link.id));

  // Update contact: set released=true, releasedAt=now
  const contactRow = await db
    .select()
    .from(contacts)
    .where(eq(contacts.id, link.contactId))
    .limit(1);

  if (contactRow.length > 0) {
    const contact = contactRow[0];
    await db
      .update(contacts)
      .set({
        released: true,
        releasedAt: new Date(),
      })
      .where(eq(contacts.id, contact.id));

    // Task 47: Queue ACCESS_CONFIRMATION email to the capsule owner
    const capsuleRow = await db
      .select()
      .from(capsules)
      .where(eq(capsules.id, capsuleId))
      .limit(1);

    if (capsuleRow.length > 0) {
      const ownerRow = await db
        .select()
        .from(users)
        .where(eq(users.id, capsuleRow[0].userId))
        .limit(1);

      if (ownerRow.length > 0) {
        await db.insert(emailQueue).values({
          id: generateId(),
          toEmail: ownerRow[0].email,
          subject: `Alert: Your Capsule '${capsuleRow[0].title}' Was Accessed`,
          bodyType: 'access_confirmation',
          bodyData: {
            // ACCESS_CONFIRMATION template data shape
            userName: ownerRow[0].email,
            capsuleName: capsuleRow[0].title,
            contactName: contact.name || contact.email,
            accessedAt: new Date().toISOString(),
            contactEmail: contact.email,
          },
          sentAt: null,
          failureReason: null,
          retryCount: 0,
          createdAt: new Date(),
        });
      }
    }
  }

  await logEvent({
    action: 'capsule_access',
    resourceType: 'release',
    resourceId: capsuleId,
    details: { contactId: link.contactId },
  });

  logger.info({ capsuleId }, 'Release link accessed and marked as used');
}
