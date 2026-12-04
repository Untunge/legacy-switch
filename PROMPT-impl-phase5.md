# PROMPT — Finish Legacy Switch Phase 5 (tasks 51–72), in two runs

Work in /home/hatch/workspace/kiroween/legacy-switch (monorepo: frontend Vite + React 18 + TS + Tailwind, backend Node + Hono + TS, Drizzle SQLite dev / Postgres prod). Follow the spec in .kiro/specs/legacy-switch/ (requirements.md, design.md, tasks.md) and steering docs in .kiro/steering/. Current count: 50/72. Tasks 51–72 are [~] (partially done, NOT verified).

Context: Kiroween 2026 submission is ALREADY submitted on Devpost (4 Dec 2026) and the app is LIVE on Railway (https://legacy-switchbackend-production.up.railway.app, demo login judge@demo.local / demo). Judges may visit the live app — do NOT break demo mode or the deployed behaviour. The remaining bonus credits expire 31 Dec 2026; the owner ordered them used to finish the app properly.

Do ONLY the work below. Do NOT change the project concept or category. Do NOT create Vercel/Fly.io accounts and do NOT pay for anything — task 65 is adapted to the existing Railway deployment (document it, don't migrate). Keep changes minimal, consistent with existing code style, and Prettier-formatted.

## Run A — tasks 51–61 (security middleware + tests)

- 51. Input validation and sanitization middleware (Zod schemas already exist in backend/src/types — wire them into routes consistently; reject malformed input with the standard error format).
- 52. CORS and security headers (restrict CORS to configured origins; add standard security headers).
- 53. HTTPS redirect and TLS enforcement (behind-proxy aware; must not break local dev or the Railway deployment — Railway terminates TLS, so respect x-forwarded-proto).
- 54. Logging and monitoring infrastructure (structured request/error logging; no secrets in logs).
- 55. Content Security Policy for XSS prevention (must not break the Vite frontend or demo mode).
- 56. Unit tests for encryption (PBKDF2, AES-GCM round-trip) — extend existing frontend crypto tests.
- 57. Property-based tests for encryption round-trip.
- 58. Tests for timer state machine.
- 59. Tests for audit log hash chain.
- 60. Integration tests for complete auth and capsule flow.
- 61. Tests for release link token validation.

## Run B — tasks 62–72 (performance, docs, polish, QA)

- 62. Performance optimization and stress testing (measure first; fix obvious hotspots only; keep it bounded and local).
- 63. Rate limiting enforcement and testing (login already limited to 5/min/IP — verify + extend sensibly to sensitive endpoints; add tests).
- 64. Documentation for deployment and operations (README/ops doc reflecting the real Railway setup, env vars incl. NPM_CONFIG_LEGACY_PEER_DEPS=true, demo mode).
- 65. Production deployment — ADAPTED: the app is already live on Railway. Verify the live URL + /health, document the deployment config in the repo. Do NOT create Vercel/Fly.io accounts, do NOT migrate, do NOT pay.
- 66. Graceful error recovery and retry logic (frontend + backend; user-facing errors stay in the standard format).
- 67. Final checkpoint — all implementation complete (full verification below).
- 68. User-facing documentation and help pages (in-app help content is fine).
- 69. Analytics and monitoring — OPTIONAL/lightweight only: no external accounts, no third-party trackers. A simple internal metrics/health view is enough; if it would need an external service, mark it skipped with a note instead of faking it.
- 70. Accessibility improvements (a11y): labels, focus states, contrast, keyboard navigation on main flows.
- 71. Performance profiling and optimization (bounded; only fix what profiling actually shows).
- 72. Final manual testing and quality assurance: exercise signup/login → create capsule → check-in → contacts → release preview/confirm → audit log, plus demo mode (demo login, 3 capsules, accelerated timers). Report honestly what was exercised and what was not.

## Verification (required after EACH run, before marking anything done)
- `npm run type-check` (root) green; `npm run lint` green; `npm run build` (frontend production build) green; `npm test` (frontend + backend) green. Fix what fails; do not mark tasks done on failing verification.
- Timeout-bounded demo-mode smoke test: backend with DEMO_MODE=true under `timeout`, demo login shows 3 capsules, audit endpoint returns entries; then stop everything. Do not leave servers running.
- Update .kiro/specs/legacy-switch/tasks.md checkboxes to [x] ONLY for items verified by the checks above. Then run `grep -c '^- \[x\]' .kiro/specs/legacy-switch/tasks.md` and confirm the count.

## Report back when done (after each run)
List: which tasks are now [x] (with the new total x/72), files changed, verification results (type-check/lint/build/test outputs, smoke-test result), and any item that could NOT be completed with the exact error. Be concrete and honest — do not claim a task is done if its verification did not pass.
