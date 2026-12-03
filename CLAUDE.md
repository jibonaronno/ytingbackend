# CLAUDE.md

Guidance for AI coding assistants working in this repository. Keep the **Project Tracking** section up to date as work progresses.

## Project overview

`ytingbackend` is a Next.js (Pages Router) + TypeScript REST backend for the Yting mobile app, deployed serverlessly on Vercel. Persistence is Supabase/PostgreSQL (accessed server-side with the service role key). Auth uses bcrypt password hashes and custom HS256 JWTs (access + refresh) signed with `jose`.

Full setup, deployment, and curl examples: [instructionA.md](./instructionA.md).

## Commands

```bash
npm install        # install dependencies
npm run dev        # local dev server at http://localhost:3000
npm run lint       # eslint .
npm run build      # next build (also type-checks)
```

There is no test suite yet. Validate changes with `npm run lint` and `npm run build`, then exercise endpoints with curl (see instructionA.md §7).

## Environment

Copy `.env.example` to `.env.local`. Required (validated in `lib/env.ts`): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `JWT_REFRESH_SECRET`. Optional: `ACCESS_TOKEN_TTL` (default `15m`), `REFRESH_TOKEN_TTL` (default `30d`), `ADMIN_DASHBOARD_KEY` (enables `/api/admin/*`; read directly in `lib/admin.ts`, not via `getEnv()`).

**Never commit secrets.** `.gitignore` ignores `.env*` (except `.env.example`). Do not add keys, tokens, or recovery codes to any tracked file, including docs.

## Architecture

```text
pages/
  index.tsx                 # landing page + admin dashboard (DB check, paginated users table)
  api/
    health.ts               # GET  /api/health
    admin/db-check.ts       # GET  /api/admin/db-check      (x-admin-key)
    admin/users.ts          # GET  /api/admin/users?page=N  (x-admin-key, 10 per page, newest first)
    auth/register.ts        # POST /api/auth/register
    auth/login.ts           # POST /api/auth/login
    auth/verify-phone.ts    # POST /api/auth/verify-phone
    auth/refresh-token.ts   # POST /api/auth/refresh-token
    users/profile.ts        # GET  /api/users/profile   (protected)
    users/[id].ts           # GET  /api/users/:id       (protected; self or admin)
lib/
  admin.ts     # x-admin-key check (timing-safe) and error-message helper for admin routes
  auth.ts      # business logic: register, login, refresh, verify phone, user lookup
  jwt.ts       # sign/verify access & refresh tokens, Bearer parsing
  env.ts       # cached, validated env config
  supabase.ts  # server-side Supabase client (service role)
  otp.ts       # OTP generation and expiry
  types.ts     # shared DB/payload/token types
middleware.ts  # verifies access token for /api/users/*, injects x-user-* headers
vercel.json    # 10s maxDuration for API routes, Cache-Control: no-store on /api/*
```

### Request flow
- API route handlers are thin: check HTTP method (405 + `Allow` header otherwise), call a `lib/auth.ts` function, map thrown `Error` messages to status codes, and respond with JSON `{ error }` on failure.
- `middleware.ts` protects `/api/users/:path*`; it sets `x-user-id`, `x-user-email`, `x-user-name`, `x-user-admin` headers for downstream handlers.
- JWTs use issuer `ytingbackend`, audience `yting-mobile-app`, and a `type` claim (`access` | `refresh`) that is checked on verification. Access and refresh tokens use different secrets.

### Database tables used
- `users` — identity, profile, `password_hash`, phone verification fields, `failed_login_attempts`, `account_locked_until`, `is_admin`, `account_status`, `is_active`.
- `phone_verification_tokens` — OTPs (`otp_code`, `expires_at`, `is_used`).
- `login_audit_log` — login attempts (success/failure reason, IP, device info, continent).

## Conventions
- Import via the `@/` path alias (e.g. `@/lib/auth`).
- Normalize email/username to trimmed lowercase; phone numbers are trimmed.
- Never return `password_hash` or tokens from the DB; use `sanitizeUser()` to build `PublicUser` responses.
- Login lockout: 5 failed attempts → locked for 15 minutes. bcrypt salt rounds: 12.
- OTP codes are returned in API responses only when `NODE_ENV !== "production"`.
- Postgres unique violation (`23505`) maps to a 400 "already exists" error.

## Project tracking

Update this section whenever a task is started, finished, or discovered.

### Done
- [x] Next.js + TypeScript scaffold for Vercel (PR #1)
- [x] Register, login (email/username/phone), refresh token, verify phone
- [x] Protected user endpoints (`/api/users/profile`, `/api/users/[id]`) with middleware
- [x] Failed-login tracking, temporary account lock, login audit log
- [x] Setup/deploy documentation (`instructionA.md`), reviewed against code and corrected
- [x] Admin dashboard on home page: DB connection check + latest users table with Prev/Next (protected by `ADMIN_DASHBOARD_KEY`)

### In progress
- (none)

### To do
- [ ] **Security:** rotate the Supabase service role key, JWT secrets, and Vercel recovery codes that were committed to `main` (commit `59da113`).
- [x] **Security:** delete `.local` and untrack `vercel-recovery-codes.txt`; both are now in `.gitignore`.
- [ ] **Security:** remove `.local` and `vercel-recovery-codes.txt` from git history (`git filter-repo`/BFG), then force-push. Decide whether `connectionA.md` (contains the publishable key only) should stay tracked.
- [ ] Remove stray files from the repo: `D--documentsA--MachineLearning--chatbot.txt` (empty), `commit_notes_01.txt`.
- [ ] Send OTPs via an SMS provider instead of only storing them.
- [ ] Refresh-token revocation/rotation (currently stateless; logout is not possible).
- [ ] Rate limiting on auth endpoints.
- [ ] Email verification flow.
- [ ] Add an automated test suite (unit tests for `lib/`, integration tests for API routes).
- [ ] Next.js 16 deprecates `middleware.ts` in favor of `proxy.ts`; migrate when convenient.

### Known issues / notes
- `copilot/nextjs-backend-structure` is fully merged into `main`; it has no unique commits.
- Docs are UTF-8 (box-drawing chars). Windows PowerShell 5.1 `Get-Content` shows them garbled unless `-Encoding UTF8` is used; the files themselves are fine.
