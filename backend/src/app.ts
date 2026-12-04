import type { Context } from 'hono';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import {
  securityHeaders,
  enforceHttps,
  corsOriginCheck,
} from './middleware/security.js';
import { requestLogger } from './middleware/request-logger.js';
import { errorHandler } from './middleware/error-handler.js';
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

  // Health check endpoint
  app.get('/health', (c: Context) => {
    return c.json({ status: 'ok', timestamp: new Date().toISOString() });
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
