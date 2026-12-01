import { db } from '../db/index.js';
import { capsules, timers } from '../db/schema.js';
import { eq, and } from 'drizzle-orm';
import { AppError, ErrorCodes } from '../types/errors.js';
import { generateId } from '../lib/crypto-utils.js';
import { logEvent } from './audit-service.js';
import logger from '../lib/logger.js';

/**
 * Capsule service
 * Design.md: Capsule CRUD with ownership verification, E2E encryption
 */

/**
 * Task 13: Create capsule
 */
export async function createCapsule(
  userId: string,
  title: string,
  encryptedContent: string,
  contentHash: string
): Promise<{
  id: string;
  title: string;
  createdAt: Date;
}> {
  const capsuleId = generateId();
  const now = new Date();

  await db.insert(capsules).values({
    id: capsuleId,
    userId,
    title,
    encryptedContent,
    contentHash,
    createdAt: now,
    updatedAt: now,
  });

  logger.info({ userId, capsuleId, title }, 'Capsule created');

  await logEvent({
    userId,
    action: 'capsule_create',
    resourceType: 'capsule',
    resourceId: capsuleId,
    details: { title },
  });

  return {
    id: capsuleId,
    title,
    createdAt: now,
  };
}

/**
 * Get capsule by ID with ownership verification
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function getCapsule(
  userId: string,
  capsuleId: string
): Promise<any> {
  const result = await db
    .select()
    .from(capsules)
    .where(and(eq(capsules.id, capsuleId), eq(capsules.userId, userId)))
    .limit(1);

  if (result.length === 0) {
    throw new AppError(ErrorCodes.CAPSULE_NOT_FOUND, 'Capsule not found', 404);
  }

  return result[0];
}

/**
 * List all capsules for a user
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function listCapsules(userId: string): Promise<any[]> {
  const rows = await db
    .select({ capsule: capsules, timer: timers })
    .from(capsules)
    .leftJoin(timers, eq(timers.capsuleId, capsules.id))
    .where(eq(capsules.userId, userId));

  return rows.map((row) => ({
    ...row.capsule,
    timer: row.timer
      ? {
          interval: row.timer.interval,
          status: row.timer.status,
          nextReleaseAt: row.timer.nextReleaseAt,
          lastCheckinAt: row.timer.lastCheckinAt,
          graceEndsAt: row.timer.graceEndsAt,
        }
      : null,
  }));
}

/**
 * Task 13: Update capsule (reject updates after release)
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function updateCapsule(
  userId: string,
  capsuleId: string,
  updates: {
    title?: string;
    encryptedContent?: string;
    contentHash?: string;
  }
): Promise<any> {
  // Get capsule with ownership check
  const capsule = await getCapsule(userId, capsuleId);

  // Check if capsule is released (via timer status)
  const timerRow = await db
    .select()
    .from(timers)
    .where(eq(timers.capsuleId, capsuleId))
    .limit(1);

  if (timerRow.length > 0 && timerRow[0].status === 'released') {
    throw new AppError(
      ErrorCodes.CAPSULE_UNAUTHORIZED,
      'Cannot update a released capsule',
      403
    );
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const updateData: any = {
    updatedAt: new Date(),
  };

  if (updates.title !== undefined) {
    updateData.title = updates.title;
  }
  if (updates.encryptedContent !== undefined) {
    updateData.encryptedContent = updates.encryptedContent;
  }
  if (updates.contentHash !== undefined) {
    updateData.contentHash = updates.contentHash;
  }

  await db.update(capsules).set(updateData).where(eq(capsules.id, capsuleId));

  logger.info({ userId, capsuleId }, 'Capsule updated');

  await logEvent({
    userId,
    action: 'capsule_update',
    resourceType: 'capsule',
    resourceId: capsuleId,
    details: { title: updateData.title || capsule.title },
  });

  return { ...capsule, ...updateData };
}

/**
 * Task 13: Delete capsule
 */
export async function deleteCapsule(
  userId: string,
  capsuleId: string
): Promise<void> {
  // Verify ownership (and capture for audit details)
  const capsule = await getCapsule(userId, capsuleId);

  await db.delete(capsules).where(eq(capsules.id, capsuleId));

  logger.info({ userId, capsuleId }, 'Capsule deleted');

  await logEvent({
    userId,
    action: 'capsule_delete',
    resourceType: 'capsule',
    resourceId: capsuleId,
    details: { title: capsule.title },
  });
}
