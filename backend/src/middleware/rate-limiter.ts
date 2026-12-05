import { Context } from 'hono';
import { hashIP } from '../lib/crypto-utils.js';

type MiddlewareFunction = (
  c: Context,
  next: () => Promise<void>
) => Promise<Response | void>;

/**
 * Rate limiting middleware (Task 63)
 * Design.md: Security - prevent brute-force on login, email bombardment
 *
 * Enforced limits (per IP, from x-forwarded-for):
 * - login:    5 requests / minute
 * - signup:   5 requests / minute
 * - release: 10 requests / 15 minutes (token + passphrase verification)
 * - email:   10 contact/email-recipient additions / minute
 *
 * Limited responses use the standard error format (429) plus a
 * Retry-After header stating when the window resets.
 */

// In-memory rate limit store (single-process only)
// TODO: Use Redis for multi-process deployments
const rateLimitStore: Record<string, Array<number>> = {};

/** Test hook: clear all windows (rate-limit tests must start clean). */
export function resetRateLimits(): void {
  for (const key of Object.keys(rateLimitStore)) delete rateLimitStore[key];
}

function clientIP(c: Context): string {
  const forwarded = c.req.header('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return '127.0.0.1';
}

/**
 * Create a rate limiter for a named scope, keyed by client IP.
 * Returns the standard 429 error response (with Retry-After) when
 * the window is exhausted.
 */
export function rateLimit(
  name: string,
  limit: number,
  windowMs: number
): MiddlewareFunction {
  return async (c: Context, next: () => Promise<void>) => {
    const ipHash = hashIP(clientIP(c));
    const key = `${name}:${ipHash}`;

    const now = Date.now();
    const windowStart = now - windowMs;

    const attempts = (rateLimitStore[key] || []).filter((t) => t > windowStart);
    rateLimitStore[key] = attempts;

    if (attempts.length >= limit) {
      const retryAfterSec = Math.max(
        1,
        Math.ceil((attempts[0] + windowMs - now) / 1000)
      );
      c.header('Retry-After', String(retryAfterSec));
      return c.json(
        {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many requests. Please try again later.',
          details: { retryAfterSeconds: retryAfterSec },
        },
        429
      ) as unknown as Response;
    }

    attempts.push(now);
    await next();
    return undefined;
  };
}

/** Login: 5 attempts per minute per IP (Task 63). */
export function rateLimitLogin(limit: number = 5, windowMs: number = 60_000) {
  return rateLimit('login', limit, windowMs);
}

/** Signup: 5 attempts per minute per IP. */
export function rateLimitSignup(limit: number = 5, windowMs: number = 60_000) {
  return rateLimit('signup', limit, windowMs);
}

/** Release link verification: 10 attempts / 15 min per IP. */
export function rateLimitRelease(
  limit: number = 10,
  windowMs: number = 15 * 60_000
) {
  return rateLimit('release', limit, windowMs);
}

/** Email-recipient additions: 10 requests per minute per IP. */
export function rateLimitEmail(limit: number = 10, windowMs: number = 60_000) {
  return rateLimit('email', limit, windowMs);
}
