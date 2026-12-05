import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { testDbReady } from './test-setup.js';
import { createApp } from './app.js';
import { rateLimitEmail, resetRateLimits } from './middleware/rate-limiter.js';
import { Hono } from 'hono';

/**
 * Task 63: Rate limiting enforcement and testing.
 * Login/signup: 5 requests per minute per IP (429 + Retry-After).
 * Release verification: 10 requests per 15 minutes per IP.
 */
describe('Rate limiting (Task 63)', () => {
  const app = createApp();

  beforeAll(async () => {
    await testDbReady;
  });

  beforeEach(() => {
    resetRateLimits();
  });

  function post(
    path: string,
    body: unknown,
    ip: string,
    headers: Record<string, string> = {}
  ) {
    return app.request(path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': ip,
        ...headers,
      },
      body: JSON.stringify(body),
    });
  }

  it('allows the first 5 login attempts from one IP then returns 429 with Retry-After', async () => {
    const badLogin = { email: 'nobody@test.local', password: 'wrongpass1' };
    let res = await post('/auth/login', badLogin, '203.0.113.10');
    expect(res.status).toBe(401); // invalid credentials, not rate limited

    for (let i = 2; i <= 5; i++) {
      res = await post('/auth/login', badLogin, '203.0.113.10');
      expect(res.status).toBe(401);
    }

    res = await post('/auth/login', badLogin, '203.0.113.10');
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBeTruthy();
    const body: any = await res.json();
    expect(body.code).toBe('RATE_LIMIT_EXCEEDED');
    const retryAfter = Number(res.headers.get('retry-after'));
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);
  });

  it('counts signup and login attempts separately', async () => {
    // Exhaust signup for this IP
    for (let i = 0; i < 5; i++) {
      const res = await post(
        '/auth/signup',
        { email: `rl-${i}@test.local`, password: 'password-1' },
        '203.0.113.11'
      );
      expect(res.status).toBe(200);
    }
    const sixth = await post(
      '/auth/signup',
      { email: 'rl-x@test.local', password: 'password-1' },
      '203.0.113.11'
    );
    expect(sixth.status).toBe(429);

    // Login from the same IP is unaffected (separate scope)
    const login = await post(
      '/auth/login',
      { email: 'rl-0@test.local', password: 'password-1' },
      '203.0.113.11'
    );
    expect(login.status).toBe(200);
  });

  it('does not rate limit a different IP', async () => {
    const badLogin = { email: 'nobody@test.local', password: 'wrongpass1' };
    for (let i = 0; i < 6; i++) {
      await post('/auth/login', badLogin, '203.0.113.12');
    }
    const other = await post('/auth/login', badLogin, '198.51.100.99');
    expect(other.status).toBe(401); // not 429
  });

  it('rate limits release link verification (10 per 15 minutes)', async () => {
    const attempt = { token: 'not-a-real-token', passphrase: 'whatever-1' };
    for (let i = 0; i < 10; i++) {
      const res = await post(
        '/releases/nonexistent/preview',
        attempt,
        '203.0.113.20'
      );
      expect([400, 404]).toContain(res.status);
    }
    const res = await post(
      '/releases/nonexistent/preview',
      attempt,
      '203.0.113.20'
    );
    expect(res.status).toBe(429);
    const body: any = await res.json();
    expect(body.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('exposes health with uptime and metrics with counts', async () => {
    const health = await app.request('/health');
    expect(health.status).toBe(200);
    const healthBody: any = await health.json();
    expect(healthBody.status).toBe('ok');
    expect(healthBody.uptimeSeconds).toBeTypeOf('number');
    expect(healthBody.memoryMB).toBeTypeOf('number');

    const metrics = await app.request('/metrics');
    expect(metrics.status).toBe(200);
    const metricsBody: any = await metrics.json();
    expect(metricsBody.data.users).toBeGreaterThanOrEqual(0);
    expect(metricsBody.data.capsules).toBeTypeOf('number');
    expect(metricsBody.data.timers).toBeDefined();
    expect(metricsBody.data.auditEntries).toBeTypeOf('number');
    expect(metricsBody.data.last24Hours.signups).toBeTypeOf('number');
    expect(metricsBody.data.failedEmails).toBeTypeOf('number');
  });

  it('rate limits email-recipient additions (10 per minute)', async () => {
    const emailApp = new Hono();
    emailApp.post('/contacts', rateLimitEmail(), (c) => c.json({ ok: true }));
    for (let i = 0; i < 10; i++) {
      const res = await emailApp.request('/contacts', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.30' },
      });
      expect(res.status).toBe(200);
    }
    const limited = await emailApp.request('/contacts', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.30' },
    });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
  });
});
