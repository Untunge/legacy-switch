# Legacy Switch: Deployment and Operations Guide

This guide covers how Legacy Switch is put together, how to run it locally, how it is deployed on Railway, and how to operate and troubleshoot it.

Live deployment: https://legacy-switchbackend-production.up.railway.app
Health check: `GET /health` returns `{"status":"ok", ...}`

Contents

1. [Architecture overview](#1-architecture-overview)
2. [Local development](#2-local-development)
3. [Environment variables](#3-environment-variables)
4. [Railway deployment](#4-railway-deployment)
5. [Demo mode](#5-demo-mode)
6. [Health check](#6-health-check)
7. [Database notes](#7-database-notes)
8. [Operations runbook](#8-operations-runbook)
9. [Troubleshooting](#9-troubleshooting)
10. [Operations checklists](#10-operations-checklists)
11. [Known limitations](#11-known-limitations)

---

## 1. Architecture overview

Legacy Switch is a digital dead man's switch. Users create encrypted capsules and check in periodically. If they stop checking in, release links are emailed to chosen contacts, who open the capsule with a passphrase.

It is an npm workspaces monorepo:

| Workspace | Stack | Role |
| --- | --- | --- |
| `frontend/` | Vite, React 18, TypeScript, Tailwind | Single-page app. Encrypts and decrypts capsule content in the browser (PBKDF2 + AES-GCM via WebCrypto). |
| `backend/` | Node.js, Hono, TypeScript | REST API, background jobs, and (in production) static file server for the built frontend. |
| `shared/` | TypeScript | Code shared between the two. |

Key points:

- **One service in production.** The backend serves the built frontend from `frontend/dist` and the API from the same origin. Requests to `/api`, `/auth`, `/capsules`, `/checkin` and `/health` go to the API. Any other `GET` returns the frontend (`index.html` for unknown paths, so client-side routes such as `/releases/:id` work).
- **Encryption is client-side.** The server stores only ciphertext. The capsule passphrase never reaches the server. Contact passphrases are stored as bcrypt hashes.
- **Background jobs** run inside the backend process via `node-cron`:
  - Every minute: timer job. Moves capsules from `active` to `grace_period` when the check-in interval passes, and from `grace_period` to `released` when the 7-day grace period ends. Release creates one single-use link per contact (valid 30 days) and queues emails.
  - Every 5 minutes: email job. Works through the `email_queue` table.
- **Audit log.** Important events (capsule created, check-in, grace period, release, access) are written to a hash-chained audit table.
- **Security middleware:** request logging with request IDs, CORS limited to `CORS_ORIGIN`, security headers including a strict Content Security Policy, HTTPS redirect when `NODE_ENV=production` and `x-forwarded-proto` is not `https`, and in-memory rate limiting (login, email, passphrase attempts).

Because the cron jobs and the rate limiter run in-process, run **one instance only**. See [Known limitations](#11-known-limitations).

## 2. Local development

Requirements: Node.js 20 or newer, npm 10 or newer.

```bash
git clone https://github.com/Untunge/legacy-switch.git
cd legacy-switch
npm install
cp .env.local.example .env.local   # then edit as needed
npm run dev
```

`npm run dev` (repo root) starts the frontend (Vite, port 5173 by default) and the backend together. The backend loads `.env.local` from the directory it is started in. Because npm workspaces run scripts from inside `backend/`, put a copy at `backend/.env.local` if values are not picked up, or export the variables in your shell.

Backend port: it is set by `PORT`. The code default and `.env.local.example` both use `3000`. If you run with `PORT=3001`, the backend listens on 3001. The startup log line `Server listening on http://localhost:<port>` shows the actual port. The Vite dev proxy for `/api` in `frontend/vite.config.ts` points at `http://localhost:3000`, so keep the two in sync if you change the port. The frontend's `VITE_API_URL` also has to match the backend address.

Other root commands:

| Command | What it does |
| --- | --- |
| `npm run build` | Builds frontend, then backend (`tsc` to `backend/dist`). |
| `npm start` | Runs the built backend (`node dist/index.js`). |
| `npm run lint` | ESLint and Prettier checks. |
| `npm run type-check` | TypeScript checks. |
| `npm test` | Frontend and backend tests (Vitest). |

Quick local check with demo data: set `DEMO_MODE=true` in `.env.local`, start the app, and log in with `judge@demo.local` / `demo` (see [Demo mode](#5-demo-mode)).

## 3. Environment variables

Backend variables (read in `backend/src/lib/env.ts`):

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | Yes | `file:./legacy.db` | Database connection string. See [Database notes](#7-database-notes). |
| `JWT_SECRET` | Yes in production | `dev-secret-change-in-production` | Signs session tokens. **Must be a long random value in production.** |
| `JWT_EXPIRY` | No | `24h` | Access token lifetime. |
| `REFRESH_TOKEN_EXPIRY` | No | `7d` | Refresh token lifetime. |
| `RESEND_API_KEY` | No | none | Email provider key. See [Known limitations](#11-known-limitations): real sending is not implemented yet. |
| `DEMO_MODE` | No | `false` | `true` enables demo account, accelerated timers, and log-only emails. |
| `DEMO_TIMER_MULTIPLIER` | No | `1000` | Timer speed-up factor in demo mode. |
| `NODE_ENV` | No | `development` | Set to `production` in production. Turns on the HTTPS redirect. |
| `PORT` | No | `3000` | HTTP port. Railway injects its own `PORT`; do not override it there. |
| `CORS_ORIGIN` | No | `http://localhost:5173` | Allowed cross-origin browser origins, comma-separated. Same-origin requests are not affected. |
| `LOG_LEVEL` | No | `info` | `debug`, `info`, `warn`, `error`. |

Frontend variables (build time, Vite): `VITE_API_URL` (API base URL; leave empty for same-origin) and `VITE_DEMO_MODE`.

Build-time variable for Railway: `NPM_CONFIG_LEGACY_PEER_DEPS=true` (see below).

Rules:

- Never commit real secrets. `.env.local` is for local use only.
- Never run production with the default `JWT_SECRET`. Generate one, for example: `openssl rand -base64 48`.

## 4. Railway deployment

The app runs as a single Railway service that serves both frontend and API.

### Required settings

| Setting | Value |
| --- | --- |
| `NPM_CONFIG_LEGACY_PEER_DEPS` | `true`. Required, otherwise `npm install` fails on a peer-dependency conflict involving `hono`. |
| `NODE_ENV` | `production` |
| `JWT_SECRET` | Long random string. |
| `DATABASE_URL` | Database location. See [Database notes](#7-database-notes). |
| `CORS_ORIGIN` | The public URL of the service, e.g. `https://legacy-switchbackend-production.up.railway.app`. |
| `DEMO_MODE` | `true` for the public demo, `false` for real use. |
| `PORT` | Provided by Railway. Do not set it yourself. |

### Steps (new deployment)

1. Create a Railway project and add a service from the GitHub repository `Untunge/legacy-switch`.
2. In the service's **Variables** tab, add the variables above. Add `NPM_CONFIG_LEGACY_PEER_DEPS=true` before the first build.
3. Make sure the service builds the whole monorepo from the repository root and then starts the backend. In effect this is:
   - Install: `npm install` (with the legacy-peer-deps variable set)
   - Build: `npm run build` (builds `frontend/dist` and `backend/dist`)
   - Start: `npm start` (runs `node dist/index.js` in `backend/`)
4. Generate a public domain under **Settings, Networking**.
5. Deploy. Watch the build logs for the install and build steps.
6. Verify: open `https://<your-domain>/health` and expect `{"status":"ok", ...}`, then open the root URL and confirm the login page loads.
7. If `DEMO_MODE=true`, log in with `judge@demo.local` / `demo`.

The repository does not contain a `railway.json`, `nixpacks.toml` or `Procfile`. Build and start commands come from the Railway service settings and the root `package.json` scripts. Confirm the exact values in the Railway dashboard when you change them; this guide does not claim to know what is currently configured there.

### Redeploying

Railway redeploys when the connected branch receives a push (if auto-deploy is enabled) or when you trigger a deploy from the dashboard. Changing a variable also triggers a redeploy.

### Rollback

In the Railway dashboard open **Deployments**, pick a previous successful deployment, and redeploy it. Rolling back code does not roll back database contents.

## 5. Demo mode

Set `DEMO_MODE=true` to make the app easy to try without waiting days for timers.

What it does:

- **Demo account** on first start, if it does not exist yet: `judge@demo.local` with password `demo`.
- **Three sample capsules** with one demo contact each, plus matching audit entries:
  1. Active capsule (weekly check-in).
  2. Capsule already in its grace period, which ends within about a minute (with the default multiplier).
  3. Capsule that has already been released and accessed.
- **Demo passphrase** for all sample capsule contacts: `demopass123`.
- **Accelerated timers.** Check-in intervals and the grace period are divided by `DEMO_TIMER_MULTIPLIER` (default 1000). A weekly interval (7 days) becomes about 10 minutes, and the 7-day grace period also about 10 minutes.
- **No real email.** Queued emails are written to the server log with a `[DEMO] Email Send Event:` prefix and marked as sent. Nothing leaves the server.

Notes:

- The sample capsule content is stored as base64 text, not real AES-GCM ciphertext, so it is only meant to show the flow. Capsules you create yourself in the UI are properly encrypted in the browser.
- Demo mode changes timer length for **all** capsules while enabled, not just demo ones. Do not enable it on an instance holding real data.
- Turning `DEMO_MODE` off does not delete the demo account or its data.
- To see demo emails: Railway dashboard, service, **Logs**, and search for `[DEMO]`.

## 6. Health check

```bash
curl -s https://legacy-switchbackend-production.up.railway.app/health
# {"status":"ok","timestamp":"2026-..."}
```

- `GET /health` returns HTTP 200 with `status: "ok"` and an ISO timestamp.
- It only proves the HTTP server is up. It does not query the database or confirm the cron jobs are running.
- Use it for Railway's health check setting and any external uptime monitor. Check the logs for `Background jobs scheduled` to confirm the jobs started.
- When `NODE_ENV=production`, requests that arrive with `x-forwarded-proto: http` are redirected (301) to HTTPS, so monitors should call the `https://` URL.

## 7. Database notes

Drizzle ORM is used with a schema in `backend/src/db/schema.ts`.

| Environment | Database | `DATABASE_URL` example |
| --- | --- | --- |
| Development | SQLite file | `file:./legacy.db` (default) |
| Production (target design) | PostgreSQL | `postgres://user:pass@host:5432/dbname` |

Current code state, stated plainly so nobody is surprised:

- `backend/src/db/index.ts` connects through `@libsql/client` (SQLite-compatible) with `drizzle-orm/libsql`. `pg` is listed as a dependency, but the code does not yet create a PostgreSQL connection. Moving production to PostgreSQL needs a code change in `db/index.ts`, `drizzle.config.ts` and the schema dialect. It is not a configuration-only change.
- If the production service uses a SQLite file, the file lives on the container filesystem. On Railway that is **wiped on every redeploy** unless a persistent volume is mounted and `DATABASE_URL` points into it (for example `file:/data/legacy.db` with a volume mounted at `/data`). Confirm what the live service uses before relying on its data.

Migrations and schema:

- Migration SQL files are in `backend/src/db/migrations/` (`0000_*.sql`, `0001_*.sql`, plus `meta/`).
- The app does **not** apply migrations on startup. Tables must exist before the server handles requests.
- Scripts in `backend/package.json`:
  - `npm run db:push -w backend` and `npm run db:migrate -w backend` both run `drizzle-kit push:sqlite`, which applies the current schema to the database in `DATABASE_URL`.
  - `npm run db:studio -w backend` opens Drizzle Studio for browsing data (local use).
- To generate a new migration after changing `schema.ts`, run `npx drizzle-kit generate:sqlite` from `backend/` and commit the new files under `src/db/migrations/`.
- If a deployment starts with an empty database, apply the schema once (run the `db:push` script with `DATABASE_URL` pointing at that database, for example with `railway run`) before first use.

## 8. Operations runbook

### Backups and recovery

The right method depends on the database in use.

**SQLite file (local, or Railway with a volume)**

- Backup: stop writes if possible, then copy the file. A consistent online copy is `sqlite3 legacy.db ".backup 'legacy-backup.db'"`. Store copies off the server.
- Restore: stop the service, replace the database file with the backup, start the service, then check `/health` and log in.
- Do this before any schema change or risky deploy.

**PostgreSQL (when adopted)**

- Backup: `pg_dump "$DATABASE_URL" -Fc -f legacy-$(date +%F).dump`. Enable the provider's automated backups as well.
- Restore: `pg_restore --clean --if-exists -d "$DATABASE_URL" legacy-YYYY-MM-DD.dump`.

**Always test restores** on a scratch database at least once. An untested backup is not a backup.

What a backup contains: user accounts (bcrypt password hashes), ciphertext capsules, contact records (bcrypt passphrase hashes), release links, timers, the email queue and the audit log. Treat backup files as sensitive.

After a restore, timers keep their stored dates. If the outage was long, capsules whose `nextReleaseAt` passed during the outage move to grace period on the next job run (within a minute), and owners receive a warning email. Consider telling affected users to check in.

### Routine tasks

- **Rotate `JWT_SECRET`:** change the variable and redeploy. All existing sessions become invalid and users log in again.
- **Change log verbosity:** set `LOG_LEVEL` and redeploy.
- **Reset the demo data:** delete the demo user and its capsules from the database (or start from a fresh database), then restart with `DEMO_MODE=true`.
- **Inspect jobs:** search logs for `Timer initialized`, `Timer entered grace period`, `Capsule released`, `Email sent`, `Email send failed`.

### Email queue behaviour

- Emails are processed every 5 minutes. A failed email is retried with a growing wait (`2^retries` minutes since creation), and after 5 retries it is marked failed with `Max retries exceeded`.
- Because real email sending is not implemented yet (see [Known limitations](#11-known-limitations)), treat release and warning emails in production as not delivered.

## 9. Troubleshooting

| Symptom | Likely cause and fix |
| --- | --- |
| Railway build fails during `npm install` with an `ERESOLVE` / peer dependency error mentioning `hono` | `NPM_CONFIG_LEGACY_PEER_DEPS=true` is missing. Add it in service variables and redeploy. |
| Service starts, then `/health` fails or the deploy is marked unhealthy | Check Logs. Look for `Missing required environment variables`, a database error, or a crash during `initializeDemoAccount` (the process exits if demo setup fails). |
| Site loads but shows a blank page or API calls fail | `frontend/dist` was not built or `VITE_API_URL` is wrong. The backend only serves the frontend if `frontend/dist/index.html` exists. Rebuild with `npm run build`. |
| Browser shows CORS errors | Frontend and API are on different origins and `CORS_ORIGIN` does not list the frontend origin exactly (scheme, host, port, no trailing slash). Same-origin deployments should not see this. |
| Redirect loop or `301` on every request | A proxy is sending `x-forwarded-proto: http` while `NODE_ENV=production`. Call the `https://` URL, and check the proxy configuration. |
| `no such table` or similar SQL error | Schema was not applied. Run the `db:push` script against the database in `DATABASE_URL`. |
| Data disappears after each deploy | SQLite file is on ephemeral storage. Mount a Railway volume and point `DATABASE_URL` at it, or move to a managed database. |
| Users cannot log in and get `429` | Rate limit: login allows 10 attempts per 15 minutes per IP (signup allows 5). The limit is in memory, so it also resets on restart. Behind a proxy all users may share an IP if `x-forwarded-for` is missing. |
| Contact cannot open a release link: "Too many failed passphrase attempts" | 10 wrong passphrases lock that contact for 15 minutes. Wait and retry. |
| Contact sees "Release link has already been used" | Links are single use. After a contact confirms access, the link no longer works. |
| Release link says expired | Links are valid for 30 days after release. |
| Demo emails not visible | Search logs for `[DEMO] Email Send Event`. They are only logged, never sent. |
| Demo timers seem too fast or slow | Adjust `DEMO_TIMER_MULTIPLIER` (higher means faster) and restart. Existing timers keep their stored dates. |
| Port mismatch locally (frontend cannot reach backend) | Backend `PORT` differs from the Vite proxy target (`localhost:3000`) or `VITE_API_URL`. Align them. |
| Audit log "Verify Hash Chain" always shows success | The button in the UI is a placeholder. Integrity checking exists in the backend (`verifyAuditLogIntegrity`) but is not wired to the button yet. |

Useful commands:

```bash
curl -i https://<domain>/health                 # liveness
railway logs                                    # tail logs (Railway CLI, if installed and linked)
npm run type-check && npm test                  # before pushing changes
```

## 10. Operations checklists

### Pre-production

- [ ] `NPM_CONFIG_LEGACY_PEER_DEPS=true` set.
- [ ] `NODE_ENV=production`.
- [ ] `JWT_SECRET` is a unique random value (not the default), stored only in Railway variables.
- [ ] `CORS_ORIGIN` matches the public URL.
- [ ] `DEMO_MODE=false` on any instance that holds real data.
- [ ] Database location decided; if SQLite, a persistent volume is mounted.
- [ ] Schema applied to the target database.
- [ ] Email delivery decision made (see limitations) and users told if emails are not sent.
- [ ] `npm run lint`, `npm run type-check` and `npm test` pass on the commit being deployed.
- [ ] Backup and restore procedure tried once on a scratch copy.

### Go-live

- [ ] Deploy succeeds and the build log has no errors.
- [ ] `GET /health` returns `{"status":"ok"}` over HTTPS.
- [ ] Logs show `Background jobs scheduled` and `Server listening`.
- [ ] Sign up a test user, create a capsule with a contact, check in, view the audit log.
- [ ] Response headers include `Content-Security-Policy` and `Strict-Transport-Security`.
- [ ] HTTP request is redirected to HTTPS.

### Post-deployment

- [ ] Watch logs for the first hour for errors in timer and email jobs.
- [ ] Set up an uptime monitor on `/health`.
- [ ] Take a first backup and record where it is stored.
- [ ] Note the deployed commit and Railway deployment ID for rollback.
- [ ] Review logs weekly for repeated `Email send failed` or `429` bursts.

## 11. Known limitations

These come from reading the current code. Resolve them before relying on the service for real end-of-life use.

1. **Email is not actually sent outside demo mode.** `email-service.ts` has a `TODO` where the Resend API call should be. With a `RESEND_API_KEY` set it only logs "Email would be sent via Resend" and marks the email as sent. Contacts therefore do not receive release emails in a non-demo deployment.
2. **Email link host is a placeholder.** Release and warning emails are built with `https://legacy-switch.local/...` URLs. They need to use the real public URL before real sending is enabled.
3. **PostgreSQL is not wired in.** See [Database notes](#7-database-notes).
4. **Single instance only.** Cron jobs and rate limits are in memory. Running two instances would run every job twice and split the rate limits.
5. **Rate-limit client IP** is taken from `x-forwarded-for`. Behind a proxy that header can contain a list, and it can be spoofed if the proxy does not overwrite it.
6. **No automatic migrations** on startup.
