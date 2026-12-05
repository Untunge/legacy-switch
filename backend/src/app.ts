import type { Context } from 'hono';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { and, eq, gte, isNotNull, isNull, sql } from 'drizzle-orm';
import { db } from './db/index.js';
import {
  users,
  capsules,
  timers,
  auditLog,
  emailQueue,
  releaseLinks,
} from './db/schema.js';
import {
  securityHeaders,
  enforceHttps,
  corsOriginCheck,
} from './middleware/security.js';
import { requestLogger } from './middleware/request-logger.js';
import { errorHandler } from './middleware/error-handler.js';
import { env } from './lib/env.js';
import authRoutes from './routes/auth.js';
import capsuleRoutes from './routes/capsules.js';
import checkinRoutes from './routes/checkin.js';
import contactRoutes from './routes/contacts.js';
import releaseRoutes from './routes/releases.js';

/**
 * Application factory (Tasks 52-55 middleware stack).
 * Kept separate from index.ts so tests can exercise the full
 * middleware + route stack without binding a port or starting cron.
 */
export function createApp() {
  const app = new Hono();

  // Task 54: structured request logging with request id
  app.use('*', requestLogger);

  // Task 52: CORS restricted to configured origins
  app.use(
    '*',
    cors({
      origin: corsOriginCheck,
      credentials: true,
    })
  );

  // Task 52: security headers (incl. Task 55 CSP) on every response
  app.use('*', securityHeaders);

  // Task 53: HTTPS redirect behind TLS-terminating proxy (prod only)
  app.use('*', enforceHttps);

  // Health check endpoint (Task 69: internal monitoring, no secrets)
  app.get('/health', (c: Context) => {
    return c.json({
      status: 'ok',
      uptimeSeconds: Math.round(process.uptime()),
      memoryMB: Math.round(process.memoryUsage().rss / 1024 / 1024),
      timestamp: new Date().toISOString(),
    });
  });

  // Task 69: lightweight internal monitoring. Aggregate counts
  // only, no user data and no external analytics service. In
  // production this endpoint is disabled unless METRICS_TOKEN is
  // configured; callers then send Authorization: Bearer <token>.
  app.get('/metrics', async (c: Context) => {
    if (env.NODE_ENV === 'production' && !env.METRICS_TOKEN) {
      return c.json({ error: 'Not Found' }, 404);
    }
    if (
      env.METRICS_TOKEN &&
      c.req.header('authorization') !== `Bearer ${env.METRICS_TOKEN}`
    ) {
      return c.json(
        { code: 'UNAUTHORIZED', message: 'Metrics token required' },
        401
      );
    }

    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [
      userCount,
      capsuleCount,
      activeTimers,
      graceTimers,
      releasedTimers,
      auditEntries,
      queuedEmails,
      failedEmails,
      releaseLinksCount,
      signups24h,
      capsulesCreated24h,
      releases24h,
      contactAccess24h,
    ] = await Promise.all([
      db.select({ value: sql<number>`count(*)` }).from(users),
      db.select({ value: sql<number>`count(*)` }).from(capsules),
      db
        .select({ value: sql<number>`count(*)` })
        .from(timers)
        .where(eq(timers.status, 'active')),
      db
        .select({ value: sql<number>`count(*)` })
        .from(timers)
        .where(eq(timers.status, 'grace_period')),
      db
        .select({ value: sql<number>`count(*)` })
        .from(timers)
        .where(eq(timers.status, 'released')),
      db.select({ value: sql<number>`count(*)` }).from(auditLog),
      db
        .select({ value: sql<number>`count(*)` })
        .from(emailQueue)
        .where(isNull(emailQueue.sentAt)),
      db
        .select({ value: sql<number>`count(*)` })
        .from(emailQueue)
        .where(
          and(isNotNull(emailQueue.sentAt), isNotNull(emailQueue.failureReason))
        ),
      db.select({ value: sql<number>`count(*)` }).from(releaseLinks),
      db
        .select({ value: sql<number>`count(*)` })
        .from(users)
        .where(gte(users.createdAt, since24h)),
      db
        .select({ value: sql<number>`count(*)` })
        .from(capsules)
        .where(gte(capsules.createdAt, since24h)),
      db
        .select({ value: sql<number>`count(*)` })
        .from(auditLog)
        .where(
          and(
            eq(auditLog.action, 'timer_released'),
            gte(auditLog.timestamp, since24h)
          )
        ),
      db
        .select({ value: sql<number>`count(*)` })
        .from(auditLog)
        .where(
          and(
            eq(auditLog.action, 'capsule_access'),
            gte(auditLog.timestamp, since24h)
          )
        ),
    ]);

    return c.json({
      success: true,
      data: {
        users: userCount[0].value,
        capsules: capsuleCount[0].value,
        timers: {
          active: activeTimers[0].value,
          gracePeriod: graceTimers[0].value,
          released: releasedTimers[0].value,
        },
        auditEntries: auditEntries[0].value,
        queuedEmails: queuedEmails[0].value,
        failedEmails: failedEmails[0].value,
        releaseLinks: releaseLinksCount[0].value,
        last24Hours: {
          signups: signups24h[0].value,
          capsulesCreated: capsulesCreated24h[0].value,
          releases: releases24h[0].value,
          contactAccesses: contactAccess24h[0].value,
        },
        processUptimeSeconds: Math.round(process.uptime()),
        memoryMB: Math.round(process.memoryUsage().rss / 1024 / 1024),
      },
    });
  });

  // API v1 routes
  app.get('/api', (c: Context) => {
    return c.json({ message: 'Legacy Switch API' });
  });

  app.route('/auth', authRoutes);
  app.route('/capsules', capsuleRoutes);
  app.route('/checkin', checkinRoutes);
  app.route('/capsules', contactRoutes);
  app.route('/releases', releaseRoutes);

  // 404 handler
  app.all('*', (c: Context) => {
    return c.json({ error: 'Not Found' }, 404);
  });

  app.onError(errorHandler);

  return app;
}
