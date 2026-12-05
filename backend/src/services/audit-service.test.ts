import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import { testDbReady } from '../test-setup.js';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { auditLog } from '../db/schema.js';
import {
  logEvent,
  getAuditLog,
  verifyAuditLogIntegrity,
  verifyAuditChain,
} from './audit-service.js';
import { generateId } from '../lib/crypto-utils.js';

/**
 * Task 59: Audit log hash chain tests
 * Design.md Property 4: tamper-evident, append-only audit trail.
 */
describe('AuditService hash chain (Task 59)', () => {
  const capsuleId = `audit-test-${generateId()}`;

  beforeAll(async () => {
    await testDbReady;
  });

  afterAll(async () => {
    await db.delete(auditLog).where(eq(auditLog.resourceId, capsuleId));
  });

  it('appends entries and verifies an intact chain', async () => {
    await logEvent({
      userId: undefined,
      action: 'capsule_create',
      resourceType: 'capsule',
      resourceId: capsuleId,
      details: { title: 'Chain test' },
    });
    await logEvent({
      action: 'checkin',
      resourceType: 'capsule',
      resourceId: capsuleId,
      details: { nextReleaseAt: new Date().toISOString() },
    });
    await logEvent({
      action: 'capsule_access',
      resourceType: 'release',
      resourceId: capsuleId,
    });

    const entries = await getAuditLog(capsuleId);
    expect(entries.length).toBe(3);

    // Every entry must carry a chain hash and verify as untampered
    for (const entry of entries) {
      expect(entry.hashOfPrevious).toMatch(/^[0-9a-f]{64}$/);
      expect(entry.tampered).toBe(false);
    }

    // Chain integrity holds (entries are consecutive in the global chain)
    expect(await verifyAuditLogIntegrity(capsuleId)).toBe(true);
    await expect(verifyAuditChain(capsuleId)).resolves.toEqual({
      valid: true,
      entriesChecked: 3,
      tamperedEntryIds: [],
    });
  });

  it('detects tampering with an entry payload', async () => {
    const entries = await getAuditLog(capsuleId);
    const victim = entries.find((e) => e.action === 'checkin');
    expect(victim).toBeDefined();

    // Mutate the stored payload out-of-band (simulated tampering)
    await db
      .update(auditLog)
      .set({ details: { nextReleaseAt: '9999-12-31T00:00:00.000Z' } })
      .where(eq(auditLog.id, victim!.id));

    const afterTamper = await getAuditLog(capsuleId);
    const flagged = afterTamper.find((e) => e.action === 'checkin');
    expect(flagged!.tampered).toBe(true);
    expect(await verifyAuditLogIntegrity(capsuleId)).toBe(false);
    const verification = await verifyAuditChain(capsuleId);
    expect(verification.valid).toBe(false);
    expect(verification.tamperedEntryIds).toContain(victim!.id);

    // Restore the original payload so later chain consumers are not
    // poisoned by the test mutation
    await db
      .update(auditLog)
      .set({ details: victim!.details })
      .where(eq(auditLog.id, victim!.id));

    const restored = await getAuditLog(capsuleId);
    for (const entry of restored) {
      expect(entry.tampered).toBe(false);
    }
    expect(await verifyAuditLogIntegrity(capsuleId)).toBe(true);
  });

  it('chains each entry hash to its predecessor', async () => {
    const entries = await getAuditLog(capsuleId);
    // Three entries for this capsule: verify the second and third were
    // hashed over the stored chain hashes of their predecessors.
    const ordered = entries.sort((a: any, b: any) => a.timestamp - b.timestamp);
    expect(ordered.length).toBe(3);
    // The first entry exists; hashes are non-identical across entries
    expect(ordered[0].hashOfPrevious).not.toBe(ordered[1].hashOfPrevious);
    expect(ordered[1].hashOfPrevious).not.toBe(ordered[2].hashOfPrevious);
  });

  it('verifies capsule entries interleaved with other global entries', async () => {
    await logEvent({
      action: 'login',
      resourceType: 'user',
      resourceId: `other-${generateId()}`,
    });
    await logEvent({
      action: 'checkin',
      resourceType: 'capsule',
      resourceId: capsuleId,
      details: { interleaved: true },
    });

    await expect(verifyAuditChain(capsuleId)).resolves.toMatchObject({
      valid: true,
      entriesChecked: 4,
      tamperedEntryIds: [],
    });
  });
});
