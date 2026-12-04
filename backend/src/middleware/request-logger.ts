import type { Context, Next } from 'hono';
import { randomUUID } from 'crypto';
import logger from '../lib/logger.js';

/**
 * Structured request logging (Task 54)
 * Design.md: Logging — method, path, status and duration per request
 * with a request id. Bodies, query strings and cookies are never logged
 * so no secrets (passwords, passphrases, tokens) can leak into logs.
 */

export async function requestLogger(c: Context, next: Next) {
  const requestId = randomUUID();
  const start = Date.now();

  await next();

  const durationMs = Date.now() - start;
  const level = c.res.status >= 500 ? 'error' : 'info';
  logger[level](
    {
      requestId,
      method: c.req.method,
      path: new URL(c.req.url).pathname,
      status: c.res.status,
      durationMs,
    },
    'request'
  );
  c.res.headers.set('X-Request-Id', requestId);
}
