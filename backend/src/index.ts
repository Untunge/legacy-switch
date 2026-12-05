import { createServer } from 'http';
import { existsSync, readFileSync, statSync } from 'fs';
import { dirname, extname, join, normalize } from 'path';
import { fileURLToPath } from 'url';
import * as cron from 'node-cron';
import { createApp } from './app.js';
import { env, validateEnv } from './lib/env.js';
import logger from './lib/logger.js';
import { runTimerJobs } from './services/timer-service.js';
import { runEmailJobs } from './services/email-service.js';
import { initializeDemoAccount } from './services/demo-account-service.js';
import { applyMigrations } from './db/migrate.js';

// Validate environment variables
validateEnv();

// Apply SQLite/libsql migrations before demo seeding, cron jobs, or
// HTTP traffic. A migration failure is fatal: serving requests
// against a missing/partial schema would only hide the problem.
try {
  await applyMigrations();
} catch (err) {
  logger.error(err, 'Failed to apply database migrations');
  process.exit(1);
}

// Initialize demo account if DEMO_MODE is enabled. Awaited so the
// demo login and its three capsules exist before judges can arrive.
if (env.DEMO_MODE) {
  try {
    await initializeDemoAccount();
  } catch (err) {
    logger.error(err, 'Failed to initialize demo account');
    process.exit(1);
  }
}

// Build the app: middleware stack (logging, CORS, security headers,
// HTTPS enforcement) + routes (Tasks 51-55)
const app = createApp();

// Start server
const port = env.PORT;

// Schedule background jobs
// Timer check every 60 seconds
cron.schedule('*/1 * * * *', async () => {
  try {
    await runTimerJobs();
  } catch (err) {
    logger.error(err, 'Timer job failed');
  }
});

// Email processing every 5 minutes
cron.schedule('*/5 * * * *', async () => {
  try {
    await runEmailJobs();
  } catch (err) {
    logger.error(err, 'Email job failed');
  }
});

logger.info('Background jobs scheduled');

// Serve the built frontend from the same origin in production, so one
// hosted service provides both the app URL and the API for judges.
const frontendDist = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'frontend',
  'dist'
);
// GET /releases/:id is the SPA release page (its API calls are POST), so it
// is deliberately not listed here.
const apiPrefixes = [
  '/api',
  '/auth',
  '/capsules',
  '/checkin',
  '/health',
  '/metrics',
];
const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function serveFrontend(
  pathname: string
): { body: Buffer; type: string } | null {
  if (!existsSync(join(frontendDist, 'index.html'))) return null;
  const relative = normalize(decodeURIComponent(pathname)).replace(
    /^(\.\.[/\\])+/,
    ''
  );
  const candidate = join(frontendDist, relative);
  const file =
    candidate.startsWith(frontendDist) &&
    existsSync(candidate) &&
    statSync(candidate).isFile()
      ? candidate
      : join(frontendDist, 'index.html');
  return {
    body: readFileSync(file),
    type: contentTypes[extname(file)] ?? 'application/octet-stream',
  };
}

// Create and start HTTP server
const server = createServer(async (req, res) => {
  const pathname = new URL(`http://${req.headers.host}${req.url}`).pathname;
  if (
    (req.method === 'GET' || req.method === 'HEAD') &&
    !apiPrefixes.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
    )
  ) {
    const asset = serveFrontend(pathname);
    if (asset) {
      res.writeHead(200, { 'Content-Type': asset.type });
      res.end(req.method === 'HEAD' ? undefined : asset.body);
      return;
    }
  }
  // Convert Node.js request to Web API Request
  const url = new URL(`http://${req.headers.host}${req.url}`);
  const headers = new Headers();

  for (const [key, value] of Object.entries(req.headers)) {
    if (value) {
      if (Array.isArray(value)) {
        value.forEach((v) => headers.append(key, v));
      } else {
        headers.set(key, value);
      }
    }
  }

  // Buffer the request body first: passing the Node stream directly as a
  // fetch body crashes Node (undici requires duplex: 'half' for streams).
  let body: Buffer | undefined;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(chunk as Buffer);
    }
    const buffered = Buffer.concat(chunks);
    body = buffered.length > 0 ? buffered : undefined;
  }

  const request = new Request(url, {
    method: req.method,
    headers,
    body,
  });

  try {
    const response = await app.fetch(request);
    res.writeHead(response.status, {
      ...Object.fromEntries(response.headers),
    });
    res.end(await response.text());
  } catch (error) {
    res.writeHead(500);
    res.end('Internal Server Error');
  }
});

server.listen(port, () => {
  logger.info(`Server listening on http://localhost:${port}`);
});

export default app;
