import { db } from '../db/index.js';
import { timers, capsules, emailQueue, users, contacts } from '../db/schema.js';
import { eq, and, lte, inArray } from 'drizzle-orm';
import { AppError, ErrorCodes } from '../types/errors.js';
import { generateId } from '../lib/crypto-utils.js';
import { logEvent, logEvents } from './audit-service.js';
import { env } from '../lib/env.js';
import logger from '../lib/logger.js';

/**
 * Timer service
 * Design.md: Timer state machine, check-in, grace period, release
 */

export type TimerInterval = 'day' | 'week' | 'month';
export type TimerStatus = 'active' | 'grace_period' | 'released';

const GRACE_PERIOD_DAYS = 7;

function getIntervalMs(interval: TimerInterval): number {
  switch (interval) {
    case 'day':
      return 24 * 60 * 60 * 1000;
    case 'week':
      return 7 * 24 * 60 * 60 * 1000;
    case 'month':
      return 30 * 24 * 60 * 60 * 1000;
  }
}

/**
 * Task 44: Apply DEMO_TIMER_MULTIPLIER when demo mode is enabled.
 * Production (DEMO_MODE=false) durations are unchanged.
 */
function getScaledDurationMs(ms: number): number {
  if (!env.DEMO_MODE) return ms;
  const multiplier = parseInt(env.DEMO_TIMER_MULTIPLIER, 10) || 1000;
  return Math.max(1, Math.round(ms / multiplier));
}

/**
 * Task 14: Initialize timer for new capsule
 */
export async function initializeTimer(
  capsuleId: string,
  interval: TimerInterval
): Promise<any> {
  const timerId = generateId();
  const now = new Date();
  const nextReleaseAt = new Date(
    now.getTime() + getScaledDurationMs(getIntervalMs(interval))
  );

  await db.insert(timers).values({
    id: timerId,
    capsuleId,
    interval,
    lastCheckinAt: now,
    nextReleaseAt,
    graceEndsAt: null,
    status: 'active',
    createdAt: now,
  });

  logger.info({ capsuleId, interval, nextReleaseAt }, 'Timer initialized');

  return {
    id: timerId,
    capsuleId,
    interval,
    nextReleaseAt,
    status: 'active',
  };
}

/**
 * Task 14: Get timer status
 */
export async function getTimerStatus(capsuleId: string): Promise<any> {
  const result = await db
    .select()
    .from(timers)
    .where(eq(timers.capsuleId, capsuleId))
    .limit(1);

  if (result.length === 0) {
    throw new AppError(ErrorCodes.TIMER_NOT_FOUND, 'Timer not found', 404);
  }

  return result[0];
}

/**
 * Task 14: Check-in endpoint
 * Design.md: Property 5 - Check-in extends timer by exact interval
 */
export async function checkIn(
  userId: string,
  capsuleId: string
): Promise<{ nextReleaseAt: Date }> {
  // Verify ownership
  const capsuleRow = await db
    .select()
    .from(capsules)
    .where(and(eq(capsules.id, capsuleId), eq(capsules.userId, userId)))
    .limit(1);

  if (capsuleRow.length === 0) {
    throw new AppError(ErrorCodes.CAPSULE_NOT_FOUND, 'Capsule not found', 404);
  }

  // Get timer
  const timerRow = await db
    .select()
    .from(timers)
    .where(eq(timers.capsuleId, capsuleId))
    .limit(1);

  if (timerRow.length === 0) {
    throw new AppError(ErrorCodes.TIMER_NOT_FOUND, 'Timer not found', 404);
  }

  const timer = timerRow[0];

  // If released, cannot check in
  if (timer.status === 'released') {
    throw new AppError(
      ErrorCodes.TIMER_NOT_FOUND,
      'Cannot check in on a released capsule',
      400
    );
  }

  const now = new Date();
  const nextReleaseAt = new Date(
    now.getTime() + getScaledDurationMs(getIntervalMs(timer.interval))
  );

  // Update timer: extend nextRelease, reset graceEndsAt, return to ACTIVE
  await db
    .update(timers)
    .set({
      lastCheckinAt: now,
      nextReleaseAt,
      graceEndsAt: null,
      status: 'active',
    })
    .where(eq(timers.id, timer.id));

  logger.info({ userId, capsuleId, nextReleaseAt }, 'Check-in successful');

  await logEvent({
    userId,
    action: 'checkin',
    resourceType: 'capsule',
    resourceId: capsuleId,
    details: { nextReleaseAt: nextReleaseAt.toISOString() },
  });

  return { nextReleaseAt };
}

/**
 * Chunk an array so inArray() queries and bulk INSERTs stay under
 * SQLite's bound-variable limit (libsql errors above a few thousand).
 */
function chunk<T>(items: T[], size = 400): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size)
    out.push(items.slice(i, i + size));
  return out;
}

async function bulkInsertEmails(
  rows: Array<Record<string, unknown>>
): Promise<void> {
  for (const batch of chunk(rows, 100)) {
    await db.insert(emailQueue).values(batch as never);
  }
}

/**
 * Task 15: Check for expired timers (background job)
 * Transitions ACTIVE → GRACE_PERIOD, sends 7-day warning
 *
 * Task 62: batched — one UPDATE for all timers, bulk email insert,
 * bulk audit entries. Keeps the 10k-capsule sweep well under a
 * minute on SQLite.
 */
export async function checkExpiredTimers(): Promise<void> {
  const now = new Date();

  // Find ACTIVE timers past nextReleaseAt
  const expiredTimers = await db
    .select()
    .from(timers)
    .where(and(eq(timers.status, 'active'), lte(timers.nextReleaseAt, now)));

  if (expiredTimers.length === 0) return;

  const graceEndsAt = new Date(
    now.getTime() + getScaledDurationMs(GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000)
  );

  // Single UPDATE for every expired timer (same grace end), chunked
  // under SQLite's variable limit
  const expiredIds = expiredTimers.map((t) => t.id);
  for (const ids of chunk(expiredIds)) {
    await db
      .update(timers)
      .set({ status: 'grace_period', graceEndsAt })
      .where(inArray(timers.id, ids));
  }

  // Batch capsule + owner lookups, then queue warning emails in bulk
  const capsuleIds = expiredTimers.map((t) => t.capsuleId);
  const capsuleRows: Array<{
    id: string;
    userId: string;
    title: string;
  }> = [];
  for (const ids of chunk(capsuleIds)) {
    capsuleRows.push(
      ...(await db
        .select({
          id: capsules.id,
          userId: capsules.userId,
          title: capsules.title,
        })
        .from(capsules)
        .where(inArray(capsules.id, ids)))
    );
  }
  const capsuleById = new Map(capsuleRows.map((c) => [c.id, c]));

  const ownerRows: Array<{ id: string; email: string }> = [];
  const ownerIds = [...new Set(capsuleRows.map((c) => c.userId))];
  for (const ids of chunk(ownerIds)) {
    ownerRows.push(
      ...(await db
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(inArray(users.id, ids)))
    );
  }
  const emailByUserId = new Map(ownerRows.map((u) => [u.id, u.email]));

  const emailRows: Array<Record<string, unknown>> = [];
  const auditEvents: Array<{
    action: 'timer_grace_period';
    resourceType: 'timer';
    resourceId: string;
    details: { graceEndsAt: string };
  }> = [];

  for (const timer of expiredTimers) {
    const capsule = capsuleById.get(timer.capsuleId);
    if (!capsule) continue;
    const ownerEmail = emailByUserId.get(capsule.userId);
    if (!ownerEmail) continue;

    emailRows.push({
      id: generateId(),
      toEmail: ownerEmail,
      subject: 'Legacy Switch: Your capsule will release in 7 days',
      bodyType: 'warning_7days',
      bodyData: {
        capsuleId: capsule.id,
        capsuleTitle: capsule.title,
        userName: ownerEmail,
        capsuleName: capsule.title,
        daysRemaining: 7,
        checkInUrl: `${env.APP_URL}/dashboard`,
      },
      sentAt: null,
      failureReason: null,
      retryCount: 0,
      createdAt: now,
    });

    auditEvents.push({
      action: 'timer_grace_period',
      resourceType: 'timer',
      resourceId: timer.capsuleId,
      details: { graceEndsAt: graceEndsAt.toISOString() },
    });
  }

  await bulkInsertEmails(emailRows);
  await logEvents(auditEvents);
}

/**
 * Task 16: Check for grace period expiration and release
 * Transitions GRACE_PERIOD → RELEASED, sends release emails
 *
 * Task 62: batched — one UPDATE, bulk audit entries, and release
 * link generation only for capsules that actually have contacts.
 */
export async function checkGracePeriodExpired(): Promise<void> {
  const now = new Date();

  // Find GRACE_PERIOD timers past graceEndsAt
  const expiredGracePeriods = await db
    .select()
    .from(timers)
    .where(
      and(eq(timers.status, 'grace_period'), lte(timers.graceEndsAt, now))
    );

  if (expiredGracePeriods.length === 0) return;

  // Single UPDATE for every expired timer, chunked under the variable limit
  const expiredIds = expiredGracePeriods.map((t) => t.id);
  for (const ids of chunk(expiredIds)) {
    await db
      .update(timers)
      .set({ status: 'released' })
      .where(inArray(timers.id, ids));
  }

  // Only capsules with contacts need release-link generation
  const capsuleIds = expiredGracePeriods.map((t) => t.capsuleId);
  const capsuleIdsWithContacts = new Set<string>();
  for (const ids of chunk(capsuleIds)) {
    const rows = await db
      .selectDistinct({ capsuleId: contacts.capsuleId })
      .from(contacts)
      .where(inArray(contacts.capsuleId, ids));
    for (const row of rows) capsuleIdsWithContacts.add(row.capsuleId);
  }

  const auditEvents: Array<{
    action: 'timer_released';
    resourceType: 'timer';
    resourceId: string;
    details: { releasedAt: string };
  }> = [];

  for (const timer of expiredGracePeriods) {
    if (capsuleIdsWithContacts.has(timer.capsuleId)) {
      await queueReleaseNotificationEmail(timer.capsuleId);
    }

    auditEvents.push({
      action: 'timer_released',
      resourceType: 'timer',
      resourceId: timer.capsuleId,
      details: { releasedAt: now.toISOString() },
    });
  }

  logger.info(
    { count: expiredGracePeriods.length },
    'Capsules released - contacts notified'
  );

  await logEvents(auditEvents);
}

/**
 * Staged warnings (product spec): T-7 warning is sent when the timer
 * enters the grace period (checkExpiredTimers). This sends the T-3
 * warning when the remaining grace time drops to 3 days, deduplicated
 * against the email queue so each capsule is warned at most once.
 */
export async function checkGraceWarnings(): Promise<void> {
  const now = new Date();
  const threeDaysMs = getScaledDurationMs(3 * 24 * 60 * 60 * 1000);

  const soonReleased = await db
    .select()
    .from(timers)
    .where(
      and(
        eq(timers.status, 'grace_period'),
        lte(timers.graceEndsAt, new Date(now.getTime() + threeDaysMs))
      )
    );

  if (soonReleased.length === 0) return;

  const capsuleIds = soonReleased.map((t) => t.capsuleId);
  const capsuleRows: Array<{
    id: string;
    userId: string;
    title: string;
  }> = [];
  for (const ids of chunk(capsuleIds)) {
    capsuleRows.push(
      ...(await db
        .select({
          id: capsules.id,
          userId: capsules.userId,
          title: capsules.title,
        })
        .from(capsules)
        .where(inArray(capsules.id, ids)))
    );
  }
  const capsuleById = new Map(capsuleRows.map((c) => [c.id, c]));

  const ownerRows: Array<{ id: string; email: string }> = [];
  const ownerIds = [...new Set(capsuleRows.map((c) => c.userId))];
  for (const ids of chunk(ownerIds)) {
    ownerRows.push(
      ...(await db
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(inArray(users.id, ids)))
    );
  }
  const emailByUserId = new Map(ownerRows.map((u) => [u.id, u.email]));

  // Which capsules already have a T-3 warning queued/sent?
  const existing = await db
    .select({ bodyData: emailQueue.bodyData })
    .from(emailQueue)
    .where(eq(emailQueue.bodyType, 'warning_3days'));
  const alreadyWarned = new Set<string>();
  for (const row of existing) {
    const data = row.bodyData as { capsuleId?: string } | null;
    if (data && typeof data.capsuleId === 'string') {
      alreadyWarned.add(data.capsuleId);
    }
  }

  const rows: Array<Record<string, unknown>> = [];
  for (const timer of soonReleased) {
    const capsule = capsuleById.get(timer.capsuleId);
    if (!capsule || alreadyWarned.has(timer.capsuleId)) continue;
    const ownerEmail = emailByUserId.get(capsule.userId);
    if (!ownerEmail) continue;

    rows.push({
      id: generateId(),
      toEmail: ownerEmail,
      subject: 'Legacy Switch: Your capsule will release in 3 days',
      bodyType: 'warning_3days',
      bodyData: {
        capsuleId: capsule.id,
        capsuleTitle: capsule.title,
        userName: ownerEmail,
        capsuleName: capsule.title,
        daysRemaining: 3,
        checkInUrl: `${env.APP_URL}/dashboard`,
      },
      sentAt: null,
      failureReason: null,
      retryCount: 0,
      createdAt: now,
    });
  }

  if (rows.length > 0) {
    await bulkInsertEmails(rows);
  }
}

/**
 * Queue release notification email
 */
async function queueReleaseNotificationEmail(capsuleId: string): Promise<void> {
  // Generate one-time release links for each contact and queue
  // their notification emails (task 47)
  const { releaseToContacts } = await import('./contact-service.js');
  await releaseToContacts(capsuleId);
}

/**
 * Background job runner (call every 60s)
 */
export async function runTimerJobs(): Promise<void> {
  try {
    await checkExpiredTimers();
    await checkGraceWarnings();
    await checkGracePeriodExpired();
  } catch (err) {
    logger.error(err, 'Error running timer jobs');
  }
}
