import { client, db } from '../db/index.js';
import { auditLog } from '../db/schema.js';
import { generateId, generateAuditHash } from '../lib/crypto-utils.js';
import logger from '../lib/logger.js';

/**
 * Audit service
 * Design.md: Property 4 - Tamper-evident audit log with hash chain
 *
 * The chain is global: every entry hashes the previous entry in
 * insertion order, regardless of capsule. SQLite rowid is the
 * insertion sequence; timestamps alone cannot order entries written
 * in the same millisecond (or a bulk timer sweep).
 */

type AuditAction =
  | 'login'
  | 'logout'
  | 'capsule_create'
  | 'capsule_update'
  | 'capsule_delete'
  | 'capsule_access'
  | 'checkin'
  | 'contact_add'
  | 'contact_remove'
  | 'release_trigger'
  | 'release_view'
  | 'timer_grace_period'
  | 'timer_released';
type AuditResourceType = 'user' | 'capsule' | 'timer' | 'contact' | 'release';

export interface AuditEvent {
  userId?: string;
  action: AuditAction;
  resourceType?: AuditResourceType;
  resourceId?: string;
  ipHash?: string;
  details?: Record<string, unknown>;
}

export interface AuditVerification {
  valid: boolean;
  entriesChecked: number;
  tamperedEntryIds: string[];
}

interface StoredAuditEntry {
  id: string;
  userId: string | null;
  action: AuditAction;
  resourceType: AuditResourceType | null;
  resourceId: string | null;
  details: Record<string, unknown> | null;
  ipHash: string | null;
  hashOfPrevious: string | null;
  timestamp: Date;
}

// Serialize chain appends inside this process. Without this, two
// concurrent events can read the same chain head and fork the chain.
// The deployment is single-instance (cron and rate limits are also
// in-process); a multi-instance deployment would need a DB lock.
let appendQueue: Promise<void> = Promise.resolve();

export async function logEvent(event: AuditEvent): Promise<void> {
  await logEvents([event]);
}

/**
 * Bulk log audit events with the hash chain preserved.
 *
 * Timer jobs can transition thousands of capsules at once; writing
 * one SELECT + one INSERT per event does not scale. This variant
 * reads the chain head once, hashes every event in memory, and
 * writes rows in chunks under SQLite's bound-variable limit.
 */
export async function logEvents(events: AuditEvent[]): Promise<void> {
  if (events.length === 0) return;

  const append = async (): Promise<void> => {
    const head = await client.execute(
      'SELECT hash_of_previous FROM audit_log ORDER BY rowid DESC LIMIT 1'
    );
    let previousHash =
      head.rows.length > 0
        ? (head.rows[0].hash_of_previous as string | null)
        : null;

    const rows: Array<Record<string, unknown>> = [];
    // Drizzle stores timestamp integers in seconds; truncate so
    // verification recomputes the exact hashed timestamp.
    const now = new Date(Math.floor(Date.now() / 1000) * 1000);

    for (const event of events) {
      const id = generateId();
      const hash = generateAuditHash(
        previousHash,
        currentEventData({
          id,
          userId: event.userId || null,
          action: event.action,
          resourceType: event.resourceType || null,
          resourceId: event.resourceId || null,
          details: event.details || null,
          ipHash: event.ipHash || null,
          timestamp: now,
        })
      );
      previousHash = hash;

      rows.push({
        id,
        userId: event.userId || null,
        action: event.action,
        resourceType: event.resourceType || null,
        resourceId: event.resourceId || null,
        details: event.details || null,
        ipHash: event.ipHash || null,
        hashOfPrevious: hash,
        timestamp: now,
      });
    }

    for (let i = 0; i < rows.length; i += 300) {
      await db.insert(auditLog).values(rows.slice(i, i + 300) as never);
    }
  };

  const queued = appendQueue.then(append, append);
  // Keep the queue alive after a failed append; the caller still
  // receives the original rejection through `queued`.
  appendQueue = queued.catch(() => undefined);
  await queued;
}

function currentEventData(entry: {
  id: string;
  userId: string | null;
  action: string;
  resourceType: string | null;
  resourceId: string | null;
  details: Record<string, unknown> | null;
  ipHash: string | null;
  timestamp: Date;
}): Record<string, unknown> {
  return {
    id: entry.id,
    userId: entry.userId,
    action: entry.action,
    resourceType: entry.resourceType,
    resourceId: entry.resourceId,
    details: entry.details,
    ipHash: entry.ipHash,
    timestamp: entry.timestamp.toISOString(),
  };
}

function legacyEventData(entry: StoredAuditEntry): Record<string, unknown> {
  // Entries written before the current hash format did not bind id,
  // user, IP hash, or timestamp. Accepting the legacy recomputation
  // keeps existing chains verifiable instead of flagging every old
  // entry as tampered after deployment.
  const eventData: Record<string, unknown> = { action: entry.action };
  if (entry.resourceType) eventData.resourceType = entry.resourceType;
  if (entry.resourceId) eventData.resourceId = entry.resourceId;
  if (entry.details) Object.assign(eventData, entry.details);
  return eventData;
}

async function readGlobalChain(): Promise<StoredAuditEntry[]> {
  const result = await client.execute(
    `SELECT id, user_id, action, resource_type, resource_id, details,
            ip_hash, hash_of_previous, timestamp
       FROM audit_log
      ORDER BY rowid ASC`
  );

  return result.rows.map((row) => {
    let details: Record<string, unknown> | null = null;
    if (typeof row.details === 'string' && row.details) {
      try {
        details = JSON.parse(row.details) as Record<string, unknown>;
      } catch {
        details = { unparseableDetails: row.details };
      }
    } else if (row.details && typeof row.details === 'object') {
      details = row.details as unknown as Record<string, unknown>;
    }

    const rawTimestamp = row.timestamp;
    const timestamp =
      typeof rawTimestamp === 'number'
        ? new Date(
            rawTimestamp < 1_000_000_000_000
              ? rawTimestamp * 1000
              : rawTimestamp
          )
        : new Date(String(rawTimestamp));

    return {
      id: String(row.id),
      userId: (row.user_id as string | null) ?? null,
      action: row.action as AuditAction,
      resourceType: (row.resource_type as AuditResourceType | null) ?? null,
      resourceId: (row.resource_id as string | null) ?? null,
      details,
      ipHash: (row.ip_hash as string | null) ?? null,
      hashOfPrevious: (row.hash_of_previous as string | null) ?? null,
      timestamp,
    };
  });
}

function tamperedIdsInChain(chain: StoredAuditEntry[]): Set<string> {
  const tampered = new Set<string>();
  let previousHash: string | null = null;

  for (const entry of chain) {
    const currentHash = generateAuditHash(
      previousHash,
      currentEventData(entry)
    );
    const legacyHash = generateAuditHash(previousHash, legacyEventData(entry));

    if (
      entry.hashOfPrevious !== currentHash &&
      entry.hashOfPrevious !== legacyHash
    ) {
      tampered.add(entry.id);
    }

    // Continue from the stored hash so one altered entry does not
    // make every successor look tampered; the altered entry itself
    // (and a deleted predecessor's successor) is what gets flagged.
    previousHash = entry.hashOfPrevious;
  }

  return tampered;
}

/**
 * Get audit log for a capsule, newest first, with a tamper flag
 * computed against the global chain.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function getAuditLog(capsuleId: string): Promise<any[]> {
  const chain = await readGlobalChain();
  const tampered = tamperedIdsInChain(chain);

  return chain
    .filter((entry) => entry.resourceId === capsuleId)
    .reverse()
    .map((entry) => {
      const isTampered = tampered.has(entry.id);
      if (isTampered) {
        logger.error(
          { capsuleId, entryId: entry.id },
          'Audit log tampering detected!'
        );
      }
      return { ...entry, tampered: isTampered };
    });
}

/**
 * Recompute the global hash chain and report the entries belonging
 * to this capsule. Verification walks the whole chain because each
 * capsule entry's predecessor may belong to another capsule/user.
 */
export async function verifyAuditChain(
  capsuleId: string
): Promise<AuditVerification> {
  const chain = await readGlobalChain();
  const tampered = tamperedIdsInChain(chain);
  const capsuleEntries = chain.filter(
    (entry) => entry.resourceId === capsuleId
  );
  const tamperedEntryIds = capsuleEntries
    .filter((entry) => tampered.has(entry.id))
    .map((entry) => entry.id);

  return {
    valid: tamperedEntryIds.length === 0,
    entriesChecked: capsuleEntries.length,
    tamperedEntryIds,
  };
}

export async function verifyAuditLogIntegrity(
  capsuleId: string
): Promise<boolean> {
  return (await verifyAuditChain(capsuleId)).valid;
}
