import type { Context, Next } from 'hono';
import { env } from '../lib/env.js';

/**
 * Security middleware (Tasks 52, 53, 55)
 * Design.md: Security — CORS, security headers, TLS enforcement, CSP
 */

/**
 * Task 55: Content Security Policy.
 * The frontend is a bundled Vite app served from the same origin, so
 * everything can be locked to 'self'. Inline styles are allowed because
 * React renders style attributes and the app uses inline styles for the
 * candle animation. No external origins, no eval.
 */
export const CSP_POLICY =
  [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ') + ';';

/**
 * Task 52: standard security headers on every response.
 */
export async function securityHeaders(c: Context, next: Next) {
  await next();
  c.res.headers.set('X-Content-Type-Options', 'nosniff');
  c.res.headers.set('X-Frame-Options', 'DENY');
  c.res.headers.set('Referrer-Policy', 'no-referrer');
  c.res.headers.set('X-Permitted-Cross-Domain-Policies', 'none');
  c.res.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  c.res.headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  c.res.headers.set(
    'Strict-Transport-Security',
    'max-age=31536000; includeSubDomains'
  );
  c.res.headers.set('Content-Security-Policy', CSP_POLICY);
}

/**
 * Task 52: CORS restricted to the configured origins.
 * CORS_ORIGIN may be a single origin or a comma-separated list.
 */
export function getAllowedOrigins(): string[] {
  return env.CORS_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

export function corsOriginCheck(origin: string | undefined) {
  const allowed = getAllowedOrigins();
  // Same-origin requests (frontend served by this backend) send no
  // Origin header or the host itself; only cross-origin browsers send it.
  if (!origin) return undefined;
  return allowed.includes(origin) ? origin : undefined;
}

/**
 * Task 53: TLS enforcement behind a proxy (Railway terminates TLS).
 * In production, any request that arrived over plain HTTP (per
 * x-forwarded-proto) is redirected to https. Requests without the
 * header (local dev) pass through untouched.
 */
export async function enforceHttps(c: Context, next: Next) {
  const proto = c.req.header('x-forwarded-proto');
  if (
    env.NODE_ENV === 'production' &&
    proto &&
    proto.split(',')[0].trim() !== 'https'
  ) {
    const url = new URL(c.req.url);
    url.protocol = 'https:';
    url.port = '';
    return c.redirect(url.toString(), 301);
  }
  await next();
  return;
}
