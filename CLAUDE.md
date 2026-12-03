# CLAUDE.md

Guidance for AI coding assistants working in this repository. Keep the **Project Tracking** section up to date as work progresses.

## Project overview

`ytingbackend` is a Next.js 16 (Pages Router) + TypeScript project deployed serverlessly on Vercel. It has two kinds of clients:

- **The Yting mobile app** uses the REST API in *token mode*: access and refresh tokens are returned in JSON bodies and sent back as `Authorization: Bearer`.
- **The web login system** consists of server-rendered pages (`/login`, `/signup`, `/verify-phone`, `/forgot-password`, `/reset-password`, `/recover-account`, `/home`, `/admin`) that call the same API in *cookie mode* (httpOnly cookies `yt_access` / `yt_refresh`, no tokens in bodies).

Persistence is Supabase/PostgreSQL (accessed server-side with the service role key). Auth uses bcrypt password hashes, custom HS256 JWTs (access + refresh) signed with `jose`, and server-side sessions in `refresh_sessions` whose refresh tokens rotate on every refresh. Optional Google sign-in verifies Google ID tokens. Email/SMS delivery is a **stub** (`lib/notify.ts`): nothing is delivered yet.

The code needs the schema changes in `db/migrations/001_auth_system.sql`; apply them in Supabase **before** deploying (without them login and register fail with a 500).

Full setup, deployment, and curl examples: [instructionA.md](./instructionA.md).

## Commands

```bash
npm install        # install dependencies
npm run dev        # local dev server at http://localhost:3000
npm run lint       # eslint .
npm run build      # next build (also type-checks)
```

There is no test suite yet. Validate changes with `npm run lint` and `npm run build`, then exercise endpoints with curl (see instructionA.md §7) and the pages in a browser (instructionA.md §12).

## Environment

Copy `.env.example` to `.env.local`.

| Variable | Required | Read in | Notes |
| --- | --- | --- | --- |
| `SUPABASE_URL` | yes | `lib/env.ts` (`getEnv()`) | |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | `lib/env.ts` | Bypasses row level security. |
| `JWT_SECRET` | yes | `lib/env.ts` | Signs access tokens; also keys the HMACs for rate-limit bucket keys and recovery code hashes. |
| `JWT_REFRESH_SECRET` | yes | `lib/env.ts` | Signs refresh tokens and derives rotated token ids. Changing it signs everyone out. |
| `ACCESS_TOKEN_TTL` | no (`15m`) | `lib/env.ts` | |
| `REFRESH_TOKEN_TTL` | no (`30d`) | `lib/env.ts` | Token-mode sessions and cookie sessions with `remember: true`. Cookie sessions without remember last `1d` (`lib/session.ts`). |
| `ADMIN_DASHBOARD_KEY` | no | `lib/admin.ts` (`process.env`) | Enables the `x-admin-key` fallback on `/api/admin/*`. When unset, any `x-admin-key` header gets 401. |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | no | `lib/google.ts`, `components/SocialSignIn.tsx` | Web OAuth client id. Shows the Google button and enables `/api/auth/google`. Inlined into the client bundle at build time: changing it needs a rebuild. |
| `GOOGLE_CLIENT_IDS` | no | `lib/google.ts` | Comma separated extra accepted ID-token audiences (mobile client ids). |
| `ALLOWED_ORIGINS` | no | `lib/csrf.ts` | Comma separated extra web origins allowed to POST to `/api/auth/*`. |
| `AUTH_EXPOSE_DEV_CODES` | no | `lib/notify.ts` | `true` exposes one-time codes in production builds, except on the Vercel production environment. Never enable for production. |

`NODE_ENV` (cookie `Secure` flag, dev codes) and `VERCEL_ENV` (dev codes) are set by Next.js / Vercel.

**Never commit secrets.** `.gitignore` ignores `.env*` (except `.env.example`). Do not add keys, tokens, or recovery codes to any tracked file, including docs.

## Architecture

```text
pages/
  _app.tsx                  # global CSS; AuthProvider seeded with pageProps.user
  _document.tsx
  index.tsx                 # redirects to /home (signed in) or /login
  login.tsx                 # sign in (cookie mode, "Remember me", Google button)     redirectIfSignedIn
  signup.tsx                # sign up (country select + phone), then /verify-phone    redirectIfSignedIn
  verify-phone.tsx          # enter / resend the phone code (signed in, phone not verified)
  forgot-password.tsx       # request a reset code, then /reset-password
  reset-password.tsx        # code + new password, then /login?reset=1
  recover-account.tsx       # send username + masked contact to an email/phone
  home.tsx                  # placeholder landing page after login, logout            requireSession
  admin.tsx                 # admin dashboard: DB check + paginated users table      requireAdmin
  api/
    health.ts               # GET  /api/health
    admin/db-check.ts       # GET  /api/admin/db-check      (admin session or x-admin-key)
    admin/users.ts          # GET  /api/admin/users?page=N  (admin session or x-admin-key; 10 per page, newest first)
    auth/register.ts        # POST /api/auth/register         (token or cookie mode)
    auth/login.ts           # POST /api/auth/login            (token or cookie mode)
    auth/google.ts          # POST /api/auth/google           (token or cookie mode)
    auth/refresh-token.ts   # POST /api/auth/refresh-token    (body token or refresh cookie)
    auth/logout.ts          # POST /api/auth/logout           (optional allDevices)
    auth/session.ts         # GET  /api/auth/session
    auth/verify-phone.ts    # POST /api/auth/verify-phone
    auth/resend-otp.ts      # POST /api/auth/resend-otp       (session required)
    auth/forgot-password.ts # POST /api/auth/forgot-password
    auth/reset-password.ts  # POST /api/auth/reset-password
    auth/recover-account.ts # POST /api/auth/recover-account
    users/profile.ts        # GET  /api/users/profile   (protected by middleware)
    users/[id].ts           # GET  /api/users/:id       (protected; self or admin)
components/    # Alert, AuthLayout, Button, CountrySelect, FormField, PasswordInput, SocialSignIn (Google button)
lib/
  admin.ts     # authorizeAdminRequest: admin session (is_admin re-checked in DB) or x-admin-key (timing-safe)
  auth.ts      # register, password login (lockout, audit log), verify phone, resend phone code
  cookies.ts   # yt_access / yt_refresh: set, clear, read
  csrf.ts      # assertSameOrigin for state-changing requests (+ ALLOWED_ORIGINS)
  env.ts       # cached, validated env config
  errors.ts    # HttpError, sendError
  geo.ts       # country guess from headers, country names, continents, signup country list
  google.ts    # Google ID token verification; find, link, or create the user
  jwt.ts       # sign/verify access & refresh tokens, Bearer parsing
  nextPath.ts  # safeNextPath for ?next= redirects
  notify.ts    # sendEmail/sendSms STUBS, shouldExposeDevCodes, masking
  otp.ts       # numeric code generation and expiry
  pageAuth.ts  # getServerSideProps guards: requireSession, requireAdmin, redirectIfSignedIn
  password.ts  # bcrypt hash/verify, 8-128 character rule
  phone.ts     # libphonenumber-js parsing to E.164 (server only)
  rateLimit.ts # RATE_LIMITS table and enforceRateLimit (DB function check_rate_limit)
  recovery.ts  # forgot/reset password, account lookup
  session.ts   # refresh_sessions: create, rotate, revoke; issueSession, resolveSession
  supabase.ts  # server-side Supabase client (service role)
  time.ts      # parseDbTimestamp
  types.ts     # shared DB/payload/token types
  users.ts     # user lookups (email/phone/username), sanitizeUser, isAccountActive
  client/api.ts          # apiFetch, ApiError, describeError (browser)
  client/AuthContext.tsx # AuthProvider / useAuth: user, setUser, logout
styles/        # CSS modules (AuthForm, AuthLayout, Form, Home, Admin, Recovery, Signup, VerifyPhone, SocialSignIn) + globals.css
types/google-gsi.d.ts   # minimal Google Identity Services types
db/migrations/001_auth_system.sql  # run once in the Supabase SQL editor (idempotent, one transaction)
middleware.ts  # verifies the access token (Bearer or yt_access cookie) for /api/users/*, injects x-user-* headers
next.config.ts # security headers, poweredByHeader off
vercel.json    # 10s maxDuration for API routes, Cache-Control: no-store on /api/*
```

### Request flow
- API route handlers are thin: check the HTTP method (405 + `Allow` header otherwise), then inside one `try`: `assertSameOrigin(req)` (POST routes), `enforceRateLimit(req, [...])`, read the body, call a `lib/` function, respond. The `catch` calls `sendError(res, error, "<generic message>")`. Deviations: `refresh-token.ts` runs the origin check and rate limit in their own `try` before reading the token so a blocked request keeps the cookies; `resend-otp.ts` resolves the session first because its limit is per user; `google.ts` checks configuration (503) and `credential` (400) before the rate limit; `logout.ts` and `session.ts` have no rate limit.
- `middleware.ts` protects `/api/users/:path*`: token from `Authorization: Bearer` or the `yt_access` cookie; it strips client-sent `x-user-*` headers and sets `x-user-id`, `x-user-email`, `x-user-name`, `x-user-admin`. It does **not** query the database, so the access token of a revoked session keeps working there until it expires.
- Pages use `getServerSideProps` guards from `lib/pageAuth.ts`, which call `resolveSession`. Browser code calls the API with `apiFetch` (same-origin, cookies); a 401 outside `/api/auth/*` triggers one cookie refresh and one retry.
- JWTs use issuer `ytingbackend`, audience `yting-mobile-app`, a `type` claim (`access` | `refresh`) and a `sid` claim (`refresh_sessions.session_id`); refresh tokens also carry a `jti`. Access and refresh tokens use different secrets. `refresh_sessions.token_hash` stores the SHA-256 of the current `jti`.
- Rotation: every refresh moves `token_hash` forward with a compare-and-swap. The previous token stays valid for 30 seconds (parallel requests get the same successor); an older token, or the previous one after the grace window, revokes the whole session (reuse detection) and returns 401.

### Database tables used
- `users` — identity, profile, `password_hash`, phone verification fields (`phone_verification_attempts`), `failed_login_attempts`, `account_locked_until`, `is_admin`, `account_status`, `is_active`, `google_sub` (added by the migration). `password_hash`, `phone_number`, `phone_country_code`, `country`, `continent` are nullable after the migration (Google-only accounts).
- `phone_verification_tokens` — phone codes (`otp_code`, `expires_at`, `is_used`).
- `login_audit_log` — login attempts (success/failure reason, IP, device info, continent).
- `refresh_sessions` — one row per signed-in device: `token_hash`, `previous_token_hash`, `rotated_at`, `remember`, `expires_at`, `revoked_at`.
- `account_recovery_tokens` — password reset codes (HMAC hashed) and account lookup records (`purpose`, `channel`, `attempts`, `used_at`).
- `auth_rate_limits` + function `check_rate_limit(p_key, p_limit, p_window_seconds)` — fixed-window counters; callable by `service_role` only.
- The three original tables use `TIMESTAMP` without time zone holding UTC; the new tables use `TIMESTAMPTZ`.
- Row level security is enabled without policies on all six tables, so only the service role key can read or write them.

## Conventions
- Import via the `@/` path alias (e.g. `@/lib/auth`).
- Expected failures: `throw new HttpError(status, message, headers?)`. Handlers end with `sendError(res, error, fallback)`, which sends `{ error }` for an `HttpError` and logs anything else and sends a generic 500 with `fallback`. Never send database error text to clients.
- Signing in: call `issueSession(user, req, res, { mode: getSessionMode(body), remember })`. `"session": "cookie"` in the body selects cookie mode: httpOnly `yt_access` + `yt_refresh` cookies (`SameSite=Lax`, `Path=/`, `Secure` in production; persistent only with `remember: true`) and a body of `{ user }` only. **Never return tokens in a cookie-mode response.** Token mode always creates a remembered session (`REFRESH_TOKEN_TTL`).
- Current user on the server (API routes and `getServerSideProps`): `resolveSession(req, res)`. It accepts a Bearer or cookie access token, checks the session row and the user in the database, and otherwise rotates the refresh cookie. It returns null for authentication failures and throws for infrastructure errors.
- Page guards: `requireSession`, `requireAdmin` (non-admins go to `/home`), `redirectIfSignedIn` from `lib/pageAuth.ts`. Only follow `?next=` through `safeNextPath`.
- Browser code: `apiFetch` / `describeError` from `lib/client/api.ts`; the signed-in user comes from `useAuth()`.
- Timestamps from `users`, `phone_verification_tokens`, `login_audit_log`: always `parseDbTimestamp()` (`lib/time.ts`) before comparing or displaying. Values from the new `TIMESTAMPTZ` tables carry an offset.
- Phone numbers: `parsePhone()` from `lib/phone.ts` (server only; the full metadata is too large for client bundles). Store E.164 in `phone_number` and the calling code (`+880`) in `phone_country_code`. Lookups use `phoneLookupCandidates()` (also matches legacy raw values). National-format numbers need a country hint: body `countryIso`, else `guessCountryIso(req)` (Vercel `x-vercel-ip-country`, then `Accept-Language`).
- Normalize email/username to trimmed lowercase. Missing `username` is derived from the email, `country`/`continent` from the phone number.
- Never return `password_hash` or tokens from the DB; use `sanitizeUser()` to build `PublicUser` responses.
- Login lockout: 5 failed attempts → locked for 15 minutes. bcrypt salt rounds: 12. Passwords: 8–128 characters.
- One-time codes go out only through `lib/notify.ts` and appear in responses (`otpCode`, `devCode`, `devPreview`) only when `shouldExposeDevCodes()` is true.
- Recovery endpoints must not reveal whether an account exists (same response either way).
- New rate limits go into `RATE_LIMITS` in `lib/rateLimit.ts`; the limiter fails open (logs and allows) when the database call fails.
- Postgres unique violation (`23505`) on insert maps to a 400 naming the field (`insertUser` in `lib/auth.ts`).

## Project tracking

Update this section whenever a task is started, finished, or discovered.

### Done
- [x] Next.js + TypeScript scaffold for Vercel (PR #1)
- [x] Register, login (email/username/phone), refresh token, verify phone
- [x] Protected user endpoints (`/api/users/profile`, `/api/users/[id]`) with middleware
- [x] Failed-login tracking, temporary account lock, login audit log
- [x] Setup/deploy documentation (`instructionA.md`), reviewed against code and corrected
- [x] Admin dashboard on home page: DB connection check + latest users table with Prev/Next (protected by `ADMIN_DASHBOARD_KEY`)
- [x] Web login UI: `/login`, `/signup`, `/verify-phone`, `/forgot-password`, `/reset-password`, `/recover-account`; `/` redirects; `/home` placeholder landing page
- [x] Sessions: `refresh_sessions` table, cookie mode (httpOnly `yt_access`/`yt_refresh`, "Remember me") next to token mode, refresh-token rotation with 30 s grace and reuse detection, logout (one device or all), password reset revokes all sessions
- [x] Rate limiting on auth endpoints (DB-backed, 429 + `Retry-After`), same-origin check on POST auth endpoints, 5 attempts per phone code, security headers
- [x] Admin gate: dashboard moved to `/admin` and requires a signed-in `is_admin` user; `/api/admin/*` accepts an admin session or `x-admin-key` (API only)
- [x] Google sign-in (`/api/auth/google`, button on login/signup) — tested with locally generated keys only, not with a real Google token
- [x] Account recovery: 6 digit reset codes (15 min, 5 attempts, 3 requests per 15 min), account lookup — delivery is still a stub
- [x] Phone normalization (libphonenumber-js, E.164); signup needs only email, password, phone
- [x] Timestamp fix: `parseDbTimestamp` for the `TIMESTAMP` (UTC) columns
- [x] Migration `db/migrations/001_auth_system.sql` written (applying it is still a to-do)

### In progress
- (none)

### To do
- [ ] **Security:** rotate the Supabase service role key, JWT secrets, and Vercel recovery codes that were committed to `main` (commit `59da113`).
- [x] **Security:** delete `.local` and untrack `vercel-recovery-codes.txt`; both are now in `.gitignore`.
- [ ] **Security:** remove `.local` and `vercel-recovery-codes.txt` from git history (`git filter-repo`/BFG), then force-push. Decide whether `connectionA.md` (contains the publishable key only) should stay tracked.
- [ ] Remove stray files from the repo: `D--documentsA--MachineLearning--chatbot.txt` (empty), `commit_notes_01.txt`.
- [ ] **Before deploying this code:** run `db/migrations/001_auth_system.sql` in the Supabase SQL editor (without it login/register return 500).
- [ ] Set the first admin after signing up: `UPDATE users SET is_admin = true WHERE email = '<your email>';`
- [ ] Configure Google OAuth (consent screen, "Web application" client, JavaScript origins), set `NEXT_PUBLIC_GOOGLE_CLIENT_ID` (and `GOOGLE_CLIENT_IDS` for mobile) in Vercel, and test with a real Google account.
- [ ] Wire a real email and SMS provider into `lib/notify.ts`. Until then, phone verification and password reset codes never reach users on the production deployment.
- [ ] Email verification flow.
- [ ] Change password while signed in.
- [ ] Add an automated test suite (unit tests for `lib/`, integration tests for API routes).
- [ ] Decide the real page after login (`/home` is a placeholder).
- [ ] Next.js 16 deprecates `middleware.ts` in favor of `proxy.ts`; migrate when convenient.

### Known issues / notes
- `copilot/nextjs-backend-structure` is fully merged into `main`; it has no unique commits.
- Docs are UTF-8 (box-drawing chars). Windows PowerShell 5.1 `Get-Content` shows them garbled unless `-Encoding UTF8` is used; the files themselves are fine.
- The secret rotation above matters more now: with the committed `JWT_SECRET` anyone can forge access tokens that `/api/users/*` accepts (middleware checks only the signature, including the `isAdmin` claim), and the service role key gives full database access.
- A revoked session's access token still works on `/api/users/*` until it expires (`ACCESS_TOKEN_TTL`, 15 minutes by default), because middleware does not query the database. Cookie pages, `/api/auth/session` and `/api/admin/*` check the session row.
- No 2FA. Email addresses are never verified for password accounts, so Google sign-in does not link to an existing password account (409).
- Codes are visible in API responses and logs whenever `shouldExposeDevCodes()` is true; `npm run dev` always shows them.
