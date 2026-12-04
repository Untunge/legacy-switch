import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { testDbReady } from '../test-setup.js';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { users, capsules, timers, emailQueue } from '../db/schema.js';
import {
  initializeTimer,
  getTimerStatus,
  checkIn,
  checkExpiredTimers,
  checkGracePeriodExpired,
} from './timer-service.js';
import { generateId } from '../lib/crypto-utils.js';
import { AppError } from '../types/errors.js';

/**
 * Task 58: Timer state machine tests
 * ACTIVE --(nextReleaseAt passes)--> GRACE_PERIOD --(graceEndsAt
 * passes)--> RELEASED, with check-in resetting to ACTIVE.
 */
describe('TimerService state machine (Task 58)', () => {
  const userId = generateId();
  const otherUserId = generateId();
  const capsuleId = generateId();

  beforeAll(async () => {
    await testDbReady;
    await db.insert(users).values([
      {
        id: userId,
        email: `timer-test-${userId.slice(0, 8)}@test.local`,
        passwordHash: 'x',
        createdAt: new Date(),
      },
      {
        id: otherUserId,
        email: `timer-other-${otherUserId.slice(0, 8)}@test.local`,
        passwordHash: 'x',
        createdAt: new Date(),
      },
    ]);
    await db.insert(capsules).values({
      id: capsuleId,
      userId,
      title: 'Timer test capsule',
      encryptedContent: 'deadbeef:deadbeef:deadbeef',
      contentHash: 'a'.repeat(64),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  });

  afterAll(async () => {
    await db.delete(users).where(eq(users.id, userId));
    await db.delete(users).where(eq(users.id, otherUserId));
  });

  it('initializes a timer in ACTIVE state with future release date', async () => {
    const timer = await initializeTimer(capsuleId, 'day');

    expect(timer.status).toBe('active');
    expect(timer.nextReleaseAt).toBeInstanceOf(Date);
    expect(timer.nextReleaseAt.getTime()).toBeGreaterThan(Date.now());

    const stored = await getTimerStatus(capsuleId);
    expect(stored.status).toBe('active');
    expect(stored.graceEndsAt).toBeNull();
  });

  it('rejects check-in for a non-owner', async () => {
    await expect(checkIn(otherUserId, capsuleId)).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('extends the timer and stays ACTIVE on check-in', async () => {
    const before = Date.now();
    const result = await checkIn(userId, capsuleId);

    // Interval 'day' = 24h (DEMO_MODE is off in tests)
    const expected = before + 24 * 60 * 60 * 1000;
    expect(result.nextReleaseAt.getTime()).toBeGreaterThan(expected - 60_000);
    expect(result.nextReleaseAt.getTime()).toBeLessThan(expected + 60_000);

    const stored = await getTimerStatus(capsuleId);
    expect(stored.status).toBe('active');
    expect(stored.graceEndsAt).toBeNull();
    expect(stored.lastCheckinAt).not.toBeNull();
  });

  it('transitions ACTIVE -> GRACE_PERIOD and queues the T-7 warning', async () => {
    // Force expiry
    await db
      .update(timers)
      .set({ nextReleaseAt: new Date(Date.now() - 1000) })
      .where(eq(timers.capsuleId, capsuleId));

    await checkExpiredTimers();

    const stored = await getTimerStatus(capsuleId);
    expect(stored.status).toBe('grace_period');
    expect(stored.graceEndsAt).not.toBeNull();
    // Grace period is 7 days
    expect(stored.graceEndsAt!.getTime()).toBeGreaterThan(
      Date.now() + 6 * 24 * 60 * 60 * 1000
    );

    const queued = await db
      .select()
      .from(emailQueue)
      .where(eq(emailQueue.bodyType, 'warning_7days'));
    expect(queued.length).toBeGreaterThan(0);
  });

  it('transitions GRACE_PERIOD -> RELEASED and triggers contact release', async () => {
    await db
      .update(timers)
      .set({ graceEndsAt: new Date(Date.now() - 1000) })
      .where(eq(timers.capsuleId, capsuleId));

    await checkGracePeriodExpired();

    const stored = await getTimerStatus(capsuleId);
    expect(stored.status).toBe('released');
  });

  it('rejects check-in on a RELEASED capsule', async () => {
    await expect(checkIn(userId, capsuleId)).rejects.toBeInstanceOf(AppError);
    try {
      await checkIn(userId, capsuleId);
      expect.unreachable();
    } catch (err) {
      expect((err as AppError).statusCode).toBe(400);
    }
  });
});
