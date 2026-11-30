# PROMPT — Finish Phase 4 of Legacy Switch (tasks 39, 40, 42, 44, 46–50 + 2 known gaps)

Work in /home/hatch/workspace/kiroween/legacy-switch (monorepo: frontend Vite + React 18 + TS + Tailwind, backend Node + Hono + TS, Drizzle SQLite dev / Postgres prod). Follow the spec in .kiro/specs/legacy-switch/ (requirements.md, design.md, tasks.md) and steering docs in .kiro/steering/. Phases 1–3 are done (37/72). Phase 4 is partially done: tasks 38, 41, 43, 45 are [x]; tasks 39, 40, 42, 44 are [-] (started, NOT verified); task 46 is [ ]; tasks 47–50 are [~]. Current count: 41/72.

Do ONLY the work below. Do NOT implement Phase 5. Do NOT commit anything to git. Do NOT change the project concept or category. Keep changes minimal, consistent with existing code style, and Prettier-formatted.

## Verified current state — trust this, do not re-derive it from scratch

- WebCrypto wrapper exists: frontend/src/lib/crypto.ts (PBKDF2 100k/SHA-256, AES-GCM-256, 96-bit nonce; encrypt returns {ciphertext, nonce, salt} hex; decrypt(ciphertext, passphrase, salt, nonce)). Stored format is `encryptedContent = "ciphertext:nonce:salt"` and `contentHash = sha256(plaintext)` (64 hex chars).
- Email templates exist: backend/src/services/EmailTemplateService.ts (WARNING_7_DAYS, WARNING_3_DAYS, RELEASE, ACCESS_CONFIRMATION). Email queue table exists; queue inserts follow the pattern in backend/src/services/timer-service.ts (db.insert(emailQueue).values({...bodyType, bodyData...})).
- Demo account exists: backend/src/services/demo-account-service.ts, DEMO_MODE=true creates judge@demo.local / demo with 3 capsules. env.DEMO_TIMER_MULTIPLIER defaults to '1000' (backend/src/lib/env.ts).
- Audit append helper: backend/src/services/audit-service.ts exports logEvent(event) (hash-chained); getAuditLog(capsuleId) exists. auth-service.ts already logs signup/login via its own inline helper — prefer the shared logEvent from audit-service for new wiring.
- Frontend type CapsuleResponse already carries nextReleaseAt; CapsuleWithTimer exists in frontend/src/types/index.ts.
- useContacts hook (frontend/src/hooks/useContacts.ts) already has addContact/removeContact wired to POST/DELETE /capsules/:id/contacts.

## Work items

### 1. Task 39 — FIX the edit-mode decrypt bug in frontend/src/pages/CapsuleFormPage.tsx
`handleDecrypt` currently calls `decrypt(capsule.encryptedContent, key, capsule.contentHash.substring(0,32), capsule.contentHash.substring(32,56))`. That is WRONG twice: contentHash is sha256(plaintext), never salt/nonce, and the first argument must be the ciphertext alone, not the whole `ciphertext:nonce:salt` string. Fix it to split `capsule.encryptedContent` on ':' into [ciphertext, nonce, salt] (same as ReleasePreviewPage does) and call `decrypt(ciphertext, passphrase, salt, nonce)`. Verify create → encrypt → edit → decrypt round-trips (the existing frontend crypto test covers the primitive; prove the page-level flow by code inspection + a small test if cheap).

### 2. Task 40 — FIX the Release Preview flow in frontend/src/pages/ReleasePreviewPage.tsx
The page currently does `GET /releases/:capsuleId?token=...` but the backend has NO GET route — only `POST /releases/:capsuleId/preview` (body {token, passphrase}, validates via release-service.validateReleaseLink) and `POST /:capsuleId/confirm` (body {token}). Rework the page: collect the passphrase FIRST, POST to /preview with {token, passphrase}, then decrypt the returned encryptedContent in the browser, display plaintext, then POST /confirm. Keep the existing decrypt/confirm behaviour otherwise. Do not invent a new backend GET endpoint.

### 3. Task 42 — Contact passphrase lockout in backend/src/services/release-service.ts
`validateReleaseLink` verifies the contact passphrase with bcrypt but has NO failed-attempt tracking. Add it: track failed attempts per contact (add `failedAttempts` + `lockedUntil` columns to the contacts table in backend/src/db/schema.ts; apply with `npm run db:push` in backend, or a migration — follow the existing Drizzle workflow), lock verification for 15 minutes after 10 consecutive failures (return 423/429 while locked), reset the counter on success. Keep constant-time/bcrypt behaviour unchanged.

### 4. Task 44 — Apply DEMO_TIMER_MULTIPLIER in backend/src/services/timer-service.ts
demo-account-service already seeds demo capsules with accelerated times, but live timer math ignores the multiplier. When DEMO_MODE is true, divide interval durations by the multiplier (from env.DEMO_TIMER_MULTIPLIER, default 1000) in `getIntervalMs` call sites used by `initializeTimer` and `checkIn`, and in the grace-period calculation in `checkExpiredTimers`. Production (DEMO_MODE=false) behaviour must be unchanged.

### 5. Task 46 — Contact form UI in frontend/src/pages/CapsuleFormPage.tsx
Add a contacts section to the capsule form using the existing useContacts addContact/removeContact: fields email, name (optional), passphrase (8+ chars, validated); list assigned contacts with remove buttons. Only in create mode the form can add contacts for the new capsule after it is created — handle the ordering sensibly (if the capsule does not exist yet, collect contacts locally and submit them right after creation; if editing, add/remove directly).

### 6. Task 47 — Contact removal invalidates tokens + access confirmation email
(a) In backend/src/services/contact-service.ts removeContact: also delete that contact's rows in releaseLinks (import releaseLinks from schema) so existing release tokens die with the contact. (b) In backend/src/services/release-service.ts confirmReleaseAccess: after marking the link used, queue an ACCESS_CONFIRMATION email to the capsule owner (look up owner email via capsules → users; use the EmailTemplateService ACCESS_CONFIRMATION template data shape; insert into emailQueue like timer-service does). In demo mode this must only log (existing email-service behaviour) and never send real mail.

### 7. Task 48 — Candle/timer urgency display
Create a reusable component (e.g. frontend/src/components/CandleTimer.tsx) and use it on DashboardPage and CapsuleDetailPage: flame height proportional to time remaining until nextReleaseAt (100% → 0%), colours gold (ACTIVE) → orange (GRACE_PERIOD) → extinguished (RELEASED). Derive status/time-remaining from the capsule's timer data already returned by the API (verify the shape; extend the backend list response only if the data is actually missing). Keep the existing Tailwind/dark styling.

### 8. Task 49 — Check-in history display on frontend/src/pages/CapsuleDetailPage.tsx
Show the last 5 check-ins with timestamps rounded to 1-hour precision, plus a "View Full History" link to the audit page. Source the history from the audit log (this depends on item 10 below logging check-ins; use getAuditLog via the existing GET /capsules/:id/audit endpoint — verify it returns entries once logging is wired). If the audit endpoint cannot supply check-in entries, add a minimal read path rather than inventing a new table.

### 9. Gap 2 — Dashboard sorts by urgency, not creation date
frontend/src/pages/DashboardPage.tsx currently sorts by createdAt desc. Change it to sort by time remaining until release (nextReleaseAt ascending; released capsules last), per Requirement 11.

### 10. Gap 1 — Wire audit logging into the flows
Using audit-service.logEvent, record entries so GET /capsules/:id/audit actually returns events (today it returns an empty list outside auth): capsule created/updated/deleted, check-in, contact added/removed, release link validated, release confirmed, timer transitions (grace period, released). Follow the auth-service entry shape (action, resourceType, resourceId, details, userId). Verify the Audit Log page then shows entries for a capsule exercised end-to-end.

### 11. Task 50 — Checkpoint
Verify the whole Phase 4 surface: capsules encrypt/decrypt correctly (create + edit + release flows), email templates queue, demo mode works (demo login + 3 capsules + accelerated timers), contacts assigned/accessed, access confirmation queued.

## Verification (required, before finishing)
- `npm run type-check` (root) green; `npm run lint` green; `npm run build` (frontend production build) green; `npm test` (frontend + backend, incl. crypto round-trip) green. Fix what fails; do not mark tasks done on failing verification.
- Timeout-bounded demo-mode smoke test: start the backend with DEMO_MODE=true (and frontend build served or vite preview) under `timeout`, exercise signup/login → create capsule → check-in → demo login shows 3 capsules → audit endpoint returns entries; then stop everything. Do not leave servers running.
- Update .kiro/specs/legacy-switch/tasks.md checkboxes for tasks 39, 40, 42, 44, 46, 47, 48, 49, 50 to [x] ONLY for items verified by the checks above. Then run `grep -c '^- \[x\]' .kiro/specs/legacy-switch/tasks.md` and confirm the count, and `grep -n '^- \[ \]' .kiro/specs/legacy-switch/tasks.md` to list what is still open (should be only Phase 5 items 51–72).

## Report back when done
List: which tasks are now [x] (with the new total x/72), files changed, verification results (type-check/lint/build/test outputs, smoke-test result), and any item that could NOT be completed with the exact error. Be concrete and honest — do not claim a task is done if its verification did not pass.
