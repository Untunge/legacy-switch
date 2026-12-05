import bcrypt from 'bcryptjs';
import { db } from '../db/index.js';
import {
  contacts,
  releaseLinks,
  capsules,
  users,
  emailQueue,
} from '../db/schema.js';
import { eq, and } from 'drizzle-orm';
import { AppError, ErrorCodes } from '../types/errors.js';
import {
  generateId,
  generateRandomToken,
  hashToken,
} from '../lib/crypto-utils.js';
import { logEvent } from './audit-service.js';
import logger from '../lib/logger.js';
import { env } from '../lib/env.js';

/**
 * Contact service
 * Design.md: Contact management, release link generation, single-use tokens
 */

/**
 * Task 19: Add contact to capsule
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function addContact(
  userId: string,
  capsuleId: string,
  email: string,
  name: string | undefined,
  passphrase: string,
  wrappedCapsulePassphrase?: string
): Promise<any> {
  // Verify capsule ownership
  const capsuleRow = await db
    .select()
    .from(capsules)
    .where(and(eq(capsules.id, capsuleId), eq(capsules.userId, userId)))
    .limit(1);

  if (capsuleRow.length === 0) {
    throw new AppError(ErrorCodes.CAPSULE_NOT_FOUND, 'Capsule not found', 404);
  }

  // Hash passphrase with bcrypt
  const passphraseHash = await bcrypt.hash(passphrase, 12);

  // Generate release token
  const releaseToken = generateRandomToken();
  const releaseTokenHash = hashToken(releaseToken);

  const contactId = generateId();

  await db.insert(contacts).values({
    id: contactId,
    capsuleId,
    email,
    name: name || null,
    releaseTokenHash,
    releaseTokenExpiry: null,
    passphraseHash,
    wrappedCapsulePassphrase: wrappedCapsulePassphrase || null,
    released: false,
    releasedAt: null,
    createdAt: new Date(),
  });

  logger.info({ userId, capsuleId, email }, 'Contact added to capsule');

  await logEvent({
    userId,
    action: 'contact_add',
    resourceType: 'capsule',
    resourceId: capsuleId,
    details: { contactEmail: email, contactId },
  });

  return {
    id: contactId,
    email,
    name,
    released: false,
  };
}

/**
 * Task 19: List contacts for capsule
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function listContacts(
  userId: string,
  capsuleId: string
): Promise<any[]> {
  // Verify capsule ownership
  const capsuleRow = await db
    .select()
    .from(capsules)
    .where(and(eq(capsules.id, capsuleId), eq(capsules.userId, userId)))
    .limit(1);

  if (capsuleRow.length === 0) {
    throw new AppError(ErrorCodes.CAPSULE_NOT_FOUND, 'Capsule not found', 404);
  }

  // Never expose passphrase/token hashes or the wrapped passphrase
  // through the owner-facing list endpoint.
  return db
    .select({
      id: contacts.id,
      capsuleId: contacts.capsuleId,
      email: contacts.email,
      name: contacts.name,
      released: contacts.released,
      releasedAt: contacts.releasedAt,
      createdAt: contacts.createdAt,
    })
    .from(contacts)
    .where(eq(contacts.capsuleId, capsuleId));
}

/**
 * Task 19: Remove contact
 */
export async function removeContact(
  userId: string,
  capsuleId: string,
  contactId: string
): Promise<void> {
  // Verify capsule ownership
  const capsuleRow = await db
    .select()
    .from(capsules)
    .where(and(eq(capsules.id, capsuleId), eq(capsules.userId, userId)))
    .limit(1);

  if (capsuleRow.length === 0) {
    throw new AppError(ErrorCodes.CAPSULE_NOT_FOUND, 'Capsule not found', 404);
  }

  // Verify contact belongs to capsule
  const contactRow = await db
    .select()
    .from(contacts)
    .where(and(eq(contacts.id, contactId), eq(contacts.capsuleId, capsuleId)))
    .limit(1);

  if (contactRow.length === 0) {
    throw new AppError(ErrorCodes.CONTACT_NOT_FOUND, 'Contact not found', 404);
  }

  // Task 47: Invalidate any release links tied to this contact so
  // outstanding one-time tokens die with the contact
  await db.delete(releaseLinks).where(eq(releaseLinks.contactId, contactId));

  await db.delete(contacts).where(eq(contacts.id, contactId));

  logger.info({ userId, capsuleId, contactId }, 'Contact removed');

  await logEvent({
    userId,
    action: 'contact_remove',
    resourceType: 'capsule',
    resourceId: capsuleId,
    details: { contactId, contactEmail: contactRow[0].email },
  });
}

/**
 * Task 16: Generate and send release links to contacts
 * Called when capsule is released
 */
export async function releaseToContacts(capsuleId: string): Promise<void> {
  // Get all contacts for capsule
  const capsuleContacts = await db
    .select()
    .from(contacts)
    .where(eq(contacts.capsuleId, capsuleId));

  // Get capsule info with owner
  const capsuleRow = await db
    .select()
    .from(capsules)
    .where(eq(capsules.id, capsuleId))
    .limit(1);

  if (capsuleRow.length === 0) return;

  // Look up owner (for RELEASE template data)
  const ownerRow = await db
    .select()
    .from(users)
    .where(eq(users.id, capsuleRow[0].userId))
    .limit(1);

  const ownerEmail = ownerRow.length > 0 ? ownerRow[0].email : 'capsule owner';

  for (const contact of capsuleContacts) {
    // Skip contacts that already received their release
    if (contact.released) continue;

    // Generate release link
    const token = generateRandomToken();
    const tokenHash = hashToken(token);

    const linkId = generateId();
    const releaseLinkExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days

    await db.insert(releaseLinks).values({
      id: linkId,
      contactId: contact.id,
      capsuleId,
      token,
      tokenHash,
      expiresAt: releaseLinkExpiry,
      viewedAt: null,
      viewCount: 0,
      createdAt: new Date(),
    });

    // Queue notification email (RELEASE template data shape)
    await db.insert(emailQueue).values({
      id: generateId(),
      toEmail: contact.email,
      subject: `Your Legacy Capsule: ${capsuleRow[0].title} Has Been Released`,
      bodyType: 'release_notification',
      bodyData: {
        userName: ownerEmail,
        capsuleName: capsuleRow[0].title,
        contactName: contact.name || contact.email,
        releaseUrl: `${env.APP_URL}/releases/${capsuleId}?token=${token}`,
        // The passphrase is shared with the contact by the owner out of
        // band; it is never stored in plaintext on the server.
        passphrase: '(shared with you separately by the capsule owner)',
      },
      sentAt: null,
      failureReason: null,
      retryCount: 0,
      createdAt: new Date(),
    });

    logger.info(
      { capsuleId, contactEmail: contact.email },
      'Release link generated and notification queued'
    );
  }

  await logEvent({
    action: 'release_trigger',
    resourceType: 'release',
    resourceId: capsuleId,
    details: {
      contactsNotified: capsuleContacts.filter((c) => !c.released).length,
    },
  });
}
