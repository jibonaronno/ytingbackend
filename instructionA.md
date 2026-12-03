# ytingbackend instructions

## 1. What this backend provides

This repository is a Next.js 16 (Pages Router) + TypeScript project designed to deploy directly to Vercel. It serves the mobile app over REST and also contains a web login system (sign up, sign in, phone verification, password recovery, and an admin dashboard).

Implemented endpoints:

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/google`
- `POST /api/auth/verify-phone`
- `POST /api/auth/resend-otp`
- `POST /api/auth/refresh-token`
- `POST /api/auth/logout`
- `GET /api/auth/session`
- `POST /api/auth/forgot-password`
- `POST /api/auth/reset-password`
- `POST /api/auth/recover-account`
- `GET /api/users/profile`
- `GET /api/users/[id]`
- `GET /api/health`
- `GET /api/admin/db-check` (admin session, or `x-admin-key`)
- `GET /api/admin/users?page=N` (admin session, or `x-admin-key`)

Web pages: `/`, `/login`, `/signup`, `/verify-phone`, `/forgot-password`, `/reset-password`, `/recover-account`, `/home`, `/admin` (see [§11](#11-web-pages)).

Core features:

- Type-safe TypeScript auth helpers
- Supabase/PostgreSQL persistence using your existing `users`, `phone_verification_tokens`, and `login_audit_log` tables plus the tables added by `db/migrations/001_auth_system.sql`
- JWT access + refresh tokens backed by server-side sessions (`refresh_sessions`); refresh tokens rotate on every refresh and logout revokes the session
- Two client modes: **token mode** (default, mobile app: tokens in the JSON body) and **cookie mode** (`"session": "cookie"`, web pages: httpOnly cookies, no tokens in the body)
- Login by email, phone number, or username; phone numbers are normalized to E.164 with `libphonenumber-js`
- Optional Google sign-in
- Password reset and account lookup by code (email/SMS delivery is **not connected yet**, see [§13](#13-known-limitations))
- Database-backed rate limits, a same-origin check on POST auth endpoints, and security headers
- Next.js middleware that protects `/api/users/*`
- Vercel-ready serverless API routes

## 2. Project structure

```text
ytingbackend/
├── pages/
│   ├── _app.tsx
│   ├── _document.tsx
│   ├── index.tsx
│   ├── login.tsx
│   ├── signup.tsx
│   ├── verify-phone.tsx
│   ├── forgot-password.tsx
│   ├── reset-password.tsx
│   ├── recover-account.tsx
│   ├── home.tsx
│   ├── admin.tsx
│   ├── api/
│   │   ├── admin/
│   │   │   ├── db-check.ts
│   │   │   └── users.ts
│   │   ├── auth/
│   │   │   ├── register.ts
│   │   │   ├── login.ts
│   │   │   ├── google.ts
│   │   │   ├── verify-phone.ts
│   │   │   ├── resend-otp.ts
│   │   │   ├── refresh-token.ts
│   │   │   ├── logout.ts
│   │   │   ├── session.ts
│   │   │   ├── forgot-password.ts
│   │   │   ├── reset-password.ts
│   │   │   └── recover-account.ts
│   │   ├── users/
│   │   │   ├── [id].ts
│   │   │   └── profile.ts
│   │   └── health.ts
├── components/
├── lib/
│   ├── client/
│   │   ├── api.ts
│   │   └── AuthContext.tsx
│   ├── admin.ts
│   ├── auth.ts
│   ├── cookies.ts
│   ├── csrf.ts
│   ├── env.ts
│   ├── errors.ts
│   ├── geo.ts
│   ├── google.ts
│   ├── jwt.ts
│   ├── nextPath.ts
│   ├── notify.ts
│   ├── otp.ts
│   ├── pageAuth.ts
│   ├── password.ts
│   ├── phone.ts
│   ├── rateLimit.ts
│   ├── recovery.ts
│   ├── session.ts
│   ├── supabase.ts
│   ├── time.ts
│   ├── types.ts
│   └── users.ts
├── styles/
├── types/
│   └── google-gsi.d.ts
├── db/
│   └── migrations/
│       └── 001_auth_system.sql
├── middleware.ts
├── next.config.ts
├── .env.example
├── vercel.json
└── package.json
```

## 3. Environment variables

Copy `.env.example` to `.env.local`.

```bash
cp .env.example .env.local
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env.local
```

Fill in these values:

- `SUPABASE_URL` = your Supabase project URL (`https://your-project.supabase.co`)
- `SUPABASE_SERVICE_ROLE_KEY` = service role key from Supabase
- `JWT_SECRET` = long random secret for access tokens (also keys the hashes of rate-limit buckets and reset codes)
- `JWT_REFRESH_SECRET` = different long random secret for refresh tokens (changing it signs everyone out)
- `ACCESS_TOKEN_TTL` = default `15m`
- `REFRESH_TOKEN_TTL` = default `30d` (mobile sessions and web sessions with "Remember me"; web sessions without it last 1 day)

Optional:

- `ADMIN_DASHBOARD_KEY` = long random key that lets scripts call `/api/admin/*` with an `x-admin-key` header. The `/admin` page does not use it (it needs a signed-in admin). If unset, any request with an `x-admin-key` header gets 401.
- `NEXT_PUBLIC_GOOGLE_CLIENT_ID` = Google OAuth **web** client id. Shows the "Sign in with Google" button and enables `POST /api/auth/google`. If unset, the button is hidden and the endpoint returns 503. It is built into the browser bundle, so after changing it you must rebuild/redeploy.
- `GOOGLE_CLIENT_IDS` = comma separated extra Google client ids whose ID tokens are accepted (for example the Android/iOS client ids of the mobile app).
- `ALLOWED_ORIGINS` = comma separated extra web origins (for example `https://admin.example.com`) allowed to send POST requests to `/api/auth/*`. Not needed for this site itself or for the mobile app.
- `AUTH_EXPOSE_DEV_CODES` = `true` shows one-time codes in API responses in a production build (for a preview deployment or `next start` testing). It is ignored on the Vercel production environment. **Never enable it for production.** `npm run dev` always shows codes.

> Do not commit `.env.local`.

## 4. Install and run locally

Before the first run, apply the database migration to the Supabase project in `.env.local` (see [§8](#8-database-notes)).

Minimal commands:

```bash
npm install
npm run dev
```

The backend will be available at:

- `http://localhost:3000/api/health`
- `http://localhost:3000/` (redirects to `/login`, or `/home` when signed in)

## 5. Build and lint

```bash
npm run lint
npm run build   # production build (also type-checks)
npm run dev     # run the dev server at http://localhost:3000/
```

### 5a. ADMIN_DASHBOARD_KEY
`ADMIN_DASHBOARD_KEY` is stored in `.env.local` (and in Vercel). It is an API-only fallback for scripts: the `/admin` page no longer asks for it; it requires a signed-in user with `is_admin = true` (see [§8](#8-database-notes) for making the first admin). In PowerShell:

```powershell
curl.exe http://localhost:3000/api/admin/db-check -H "x-admin-key: $key"
# Replace $key with ADMIN_DASHBOARD_KEY from .env.local
```

A wrong key is rejected with 401 `Invalid admin key`; it never falls back to the session.

## 6. Deploy to Vercel

> **Order matters:** apply `db/migrations/001_auth_system.sql` to the production Supabase project **before** deploying this code. Without it, login and register fail with a 500 because the `refresh_sessions` table does not exist (see [§8](#8-database-notes)).

### Option A: Git-based deployment (recommended)
1. Run the migration in the Supabase SQL editor.
2. Push this repository to GitHub.
3. Import the repository into Vercel.
4. Add the environment variables from section 3 in the Vercel project settings: the required ones, plus `ADMIN_DASHBOARD_KEY`, `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_IDS`, `ALLOWED_ORIGINS` if you use them. Do **not** set `AUTH_EXPOSE_DEV_CODES` for Production.
5. Deploy.
6. Sign up on the deployed site and make yourself admin (§8).

### Option B: Vercel CLI

```bash
npm install -g vercel
vercel
vercel --prod
```

When prompted, link the project and set the same environment variables in Vercel.

### 6a. Google sign-in setup (optional)

1. In the Google Cloud console, open **APIs & Services** and configure the **OAuth consent screen** (app name, support email; the default `openid`, `email` and `profile` scopes are enough). While the app is in testing mode, only listed test users can sign in.
2. Under **Credentials**, create an **OAuth client ID** with application type **Web application**.
3. Under **Authorized JavaScript origins**, add the production domain (for example `https://your-app.vercel.app` and any custom domain) and `http://localhost:3000` for local testing. Google also recommends adding `http://localhost` for local tests.
4. No redirect URI is needed: the button uses a popup and the page posts the ID token to `/api/auth/google`. The client secret is not used.
5. Set the client id as `NEXT_PUBLIC_GOOGLE_CLIENT_ID` in Vercel (and in `.env.local`), then redeploy so the browser bundle picks it up.
6. For the mobile app, add the ids of the other clients whose ID tokens it sends (the token's `aud` claim) to `GOOGLE_CLIENT_IDS`, comma separated. The app then calls `POST /api/auth/google` in token mode.

Notes: a Google account is linked to an existing account with the same email only when that account's email is verified. Password accounts never have a verified email yet, so for them Google sign-in returns 409 and the user signs in with the password instead. Google sign-in has so far been tested only with locally generated keys, not with a real Google client.

## 7. REST API request examples

The examples use `http://localhost:3000` and bash; replace the host with your deployment URL. In Windows PowerShell use `curl.exe` and put the JSON in a file (`-d "@body.json"`).

### Token mode and cookie mode

`register`, `login`, `google` and `refresh-token` work in two modes:

- **Token mode** (default, used by the mobile app): the response body contains `accessToken` and `refreshToken`. Send `Authorization: Bearer YOUR_ACCESS_TOKEN` to protected endpoints and keep the refresh token yourself. Sessions last `REFRESH_TOKEN_TTL`.
- **Cookie mode** (`"session": "cookie"` in the body, used by the web pages): the server sets the httpOnly cookies `yt_access` and `yt_refresh` (`SameSite=Lax`, `Path=/`, `Secure` in production) and the body contains **no tokens**. With `"remember": true` the cookies are persistent and the session lasts `REFRESH_TOKEN_TTL`; otherwise they are browser-session cookies and the session expires on the server after 1 day.

With curl, cookie mode needs a cookie jar: `-c cookies.txt -b cookies.txt`. The jar contains live session tokens; delete it when you are done and never commit it.

Every refresh rotates the refresh token, so always keep the new one. The previous token is still accepted for 30 seconds (for parallel requests); presenting an older one revokes the whole session.

### Health check

```bash
curl http://localhost:3000/api/health
```

### Register

```bash
curl -X POST http://localhost:3000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "username": "demo-user",
    "email": "demo@example.com",
    "password": "StrongPass123!",
    "phoneNumber": "+15550001111",
    "phoneCountryCode": "+1",
    "country": "United States",
    "continent": "North America",
    "firstName": "Demo",
    "lastName": "User",
    "preferredLanguage": "en"
  }'
```

Only `email`, `password` and `phoneNumber` are required. Minimal example:

```bash
curl -X POST http://localhost:3000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "email": "demo2@example.com",
    "password": "StrongPass123!",
    "phoneNumber": "+8801712345678"
  }'
```

Cookie mode, with a national-format phone number and a country hint:

```bash
curl -c cookies.txt -b cookies.txt -X POST http://localhost:3000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "email": "web@example.com",
    "password": "StrongPass123!",
    "phoneNumber": "01712345679",
    "countryIso": "BD",
    "session": "cookie",
    "remember": true
  }'
```

Field rules:
- `phoneNumber`: E.164 (`+8801712345678`), formatted (`+880 1712-345678`), or national format (`01712345678`) with a hint: `countryIso` (`"BD"`) or `phoneCountryCode` (`"+880"`). Without a hint the server guesses the country from Vercel's `x-vercel-ip-country` header or the `Accept-Language` region. It is stored in E.164 in `phone_number`, with the calling code in `phone_country_code`.
- `username`: optional; derived from the email when missing.
- `country`, `continent`: optional; derived from the phone number when missing.
- `password`: 8 to 128 characters.
- Also optional: `firstName`, `lastName`, `dateOfBirth`, `gender`, `timezone`, `preferredLanguage` (default `en`), `metadata`.

Response `201` (token mode; in cookie mode `accessToken` and `refreshToken` are absent):

```json
{
  "accessToken": "...",
  "refreshToken": "...",
  "phoneVerification": {
    "delivered": false,
    "expiresAt": "2026-01-01T00:10:00.000Z",
    "otpCode": "123456",
    "phoneVerified": false
  },
  "user": { "user_id": "...", "email": "demo2@example.com", "phone_number": "+8801712345678", "phone_country_code": "+880", "country": "Bangladesh", "continent": "Asia" }
}
```

Expected result:
- user record is created in Supabase
- a phone code (valid 10 minutes) is created in `phone_verification_tokens`
- a session is created: tokens in the body (token mode) or cookies (cookie mode)
- `phoneVerification.delivered` is always `false` for now: no SMS provider is connected
- `phoneVerification.otpCode` is only included when development codes are exposed (`npm run dev`, or `AUTH_EXPOSE_DEV_CODES=true` outside the Vercel production environment). **On the production deployment the code does not reach the user.**

Errors: `400` for invalid input (`email, password, and phoneNumber are required`, `A valid phone number is required`, `Password must be at least 8 characters long`, ...), `400` `An account with this email already exists` (or `phone number` / `username`), `429` rate limit.

### Verify phone

Signed in with cookies:

```bash
curl -c cookies.txt -b cookies.txt -X POST http://localhost:3000/api/auth/verify-phone \
  -H "Content-Type: application/json" \
  -d '{ "otpCode": "123456" }'
```

Token mode:

```bash
curl -X POST http://localhost:3000/api/auth/verify-phone \
  -H "Authorization: Bearer YOUR_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "otpCode": "123456" }'
```

Older clients without a session can still send `userId`; it is ignored when the request has a session:

```bash
curl -X POST http://localhost:3000/api/auth/verify-phone \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "USER_ID_FROM_REGISTER_RESPONSE",
    "otpCode": "OTP_FROM_REGISTER_RESPONSE"
  }'
```

Response `200`: `{ "message": "Phone number verified successfully", "user": { ... } }`.

Errors (`400`): `userId and otpCode are required`, `No active verification code found`, `Verification code has expired`, `Invalid verification code`, `Too many incorrect attempts. Request a new code.` (after 5 wrong guesses the code stops working).

### Resend phone code

Requires a session (cookies or Bearer). Any earlier code stops working.

```bash
curl -c cookies.txt -b cookies.txt -X POST http://localhost:3000/api/auth/resend-otp \
  -H "Content-Type: application/json" \
  -d '{}'
```

Response `200`:

```json
{
  "message": "Verification code created, but SMS delivery is not available yet",
  "phoneVerification": { "delivered": false, "expiresAt": "...", "otpCode": "654321" }
}
```

Errors: `401` `Not authenticated`, `400` `Phone number is already verified` / `No phone number on this account`, `429` `Please wait before requesting another code` (60 seconds between codes, with `Retry-After`) or the rate limit (5 per hour per user).

### Login

```bash
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "identifier": "demo@example.com",
    "password": "StrongPass123!"
  }'
```

Response `200` (token mode): `{ "accessToken": "...", "refreshToken": "...", "user": { ... } }`.

Cookie mode (response body is `{ "user": { ... } }`, the tokens are in `cookies.txt`):

```bash
curl -c cookies.txt -b cookies.txt -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "identifier": "demo@example.com",
    "password": "StrongPass123!",
    "session": "cookie",
    "remember": true
  }'
```

`identifier` supports:
- email
- username
- phone number: E.164 (`+8801712345678`), formatted (`+880 1712-345678`), or national format (`01712345678`). For national format send `"countryIso": "BD"`; otherwise the country is guessed from Vercel's `x-vercel-ip-country` header or `Accept-Language`.

Optional: `deviceInfo` and `continent` (stored in `login_audit_log`).

Errors (`400`): `identifier and password are required`, `Invalid credentials` (also for accounts without a password, such as Google-only accounts), `Account is temporarily locked` (15 minutes after 5 failed attempts), `Account is inactive`. `429` for the rate limit.

### Google sign-in

The client obtains a Google ID token (Google Identity Services on the web, Google Sign-In on mobile) and posts it as `credential`:

```bash
curl -X POST http://localhost:3000/api/auth/google \
  -H "Content-Type: application/json" \
  -d '{ "credential": "GOOGLE_ID_TOKEN" }'
```

Add `"session": "cookie", "remember": true` and the cookie jar for cookie mode. The response has the same shape as login. A new user is created with a verified email, no password and no phone number; an existing account is reused when it is already linked to this Google account, or linked when its email is verified.

Errors: `400` `credential is required`, `401` `Google sign-in failed` (invalid or expired token, wrong audience, unverified Google email), `409` `This email is linked to a different Google account`, `409` `An account with this email already exists. Sign in with your password instead.`, `503` `Google sign-in is not configured`, `429`.

### Refresh token

```bash
curl -X POST http://localhost:3000/api/auth/refresh-token \
  -H "Content-Type: application/json" \
  -d '{
    "refreshToken": "YOUR_REFRESH_TOKEN"
  }'
```

Response `200`: `{ "accessToken": "...", "refreshToken": "...", "user": { ... } }`. Replace the stored refresh token with the new one.

Cookie mode (no body needed; new cookies are written to the jar, the body is `{ "user": { ... } }`):

```bash
curl -c cookies.txt -b cookies.txt -X POST http://localhost:3000/api/auth/refresh-token
```

Errors: `400` `refreshToken is required`, `401` `Invalid or expired refresh token` (in cookie mode the cookies are cleared), `400` `Account is inactive`, `429`.

### Current session

```bash
curl -c cookies.txt -b cookies.txt http://localhost:3000/api/auth/session
```

Also accepts `Authorization: Bearer YOUR_ACCESS_TOKEN`. Response `200`: `{ "user": { ... } }`, or `401` `Not authenticated`. Unlike `/api/users/*`, this checks the session in the database, and with cookies it refreshes an expired access cookie.

### Logout

Cookie mode:

```bash
curl -c cookies.txt -b cookies.txt -X POST http://localhost:3000/api/auth/logout \
  -H "Content-Type: application/json" \
  -d '{}'
```

Token mode (or send `Authorization: Bearer YOUR_ACCESS_TOKEN` instead of the body):

```bash
curl -X POST http://localhost:3000/api/auth/logout \
  -H "Content-Type: application/json" \
  -d '{ "refreshToken": "YOUR_REFRESH_TOKEN" }'
```

Add `"allDevices": true` to revoke every session of the user; it is only honoured when the presented session was still active. The response is always `200` `{ "message": "Logged out" }` and the cookies are cleared. Access tokens that were already issued keep working on `/api/users/*` until they expire.

### Forgot password

```bash
curl -X POST http://localhost:3000/api/auth/forgot-password \
  -H "Content-Type: application/json" \
  -d '{ "identifier": "demo@example.com" }'
```

Response `200`, the same whether or not the account exists:

```json
{
  "channel": "email",
  "expiresInMinutes": 15,
  "message": "If an account matches, a reset code has been sent.",
  "devCode": "123456"
}
```

- `identifier` is an email or username (code by email) or a phone number (code by SMS; `countryIso` works as for login).
- Codes have 6 digits, expire after 15 minutes, allow 5 attempts, and only the newest code works. At most 3 codes per account per 15 minutes; further requests get the same response but no new code.
- `devCode` only appears when development codes are exposed and a code was created. Delivery is a stub: **on the production deployment the code does not reach the user.**

Errors: `400` `identifier is required`, `429`.

### Reset password

```bash
curl -X POST http://localhost:3000/api/auth/reset-password \
  -H "Content-Type: application/json" \
  -d '{
    "identifier": "demo@example.com",
    "code": "123456",
    "newPassword": "NewStrongPass456!"
  }'
```

Response `200`: `{ "message": "Password updated. You can now sign in." }`. The account lock is cleared and **all sessions of the account are revoked**.

Errors (`400`): `Invalid or expired code` (wrong, expired, already used, out of attempts, or no such account), `identifier is required`, `code is required`, password length errors. `429`.

### Recover account

Sends the username and a masked version of the other contact to the email address or phone number given:

```bash
curl -X POST http://localhost:3000/api/auth/recover-account \
  -H "Content-Type: application/json" \
  -d '{ "identifier": "+8801712345678" }'
```

Response `200`, the same whether or not the account exists (`devPreview` only when development codes are exposed):

```json
{
  "channel": "sms",
  "message": "If an account matches, we sent its sign-in details to that contact.",
  "devPreview": { "username": "demo2", "email": "de***@example.com", "phone": "+88*********78" }
}
```

Usernames are not accepted as contacts (same response, nothing sent). At most 3 lookups per account per 15 minutes. Errors: `400` `identifier is required`, `429`.

### Get current profile

```bash
curl http://localhost:3000/api/users/profile \
  -H "Authorization: Bearer YOUR_ACCESS_TOKEN"
```

With cookies: `curl -b cookies.txt http://localhost:3000/api/users/profile`. The middleware does not refresh tokens: an expired access token returns `401` `Invalid or expired token` (call `refresh-token` first), a missing one `401` `Missing bearer token`.

### Get user by id

```bash
curl http://localhost:3000/api/users/USER_ID \
  -H "Authorization: Bearer YOUR_ACCESS_TOKEN"
```

Notes:
- non-admin users can only fetch their own record (`403` `Forbidden` otherwise)
- admins can fetch other users (based on the `isAdmin` claim in the access token)
- an id that matches no user returns `404` `User not found`

### Admin endpoints

The dashboard is the `/admin` page ([§11](#11-web-pages)). The same data is available from the API with an admin session (cookies from a cookie-mode login, or `Authorization: Bearer`):

```bash
curl -c cookies.txt -b cookies.txt http://localhost:3000/api/admin/db-check
curl -c cookies.txt -b cookies.txt "http://localhost:3000/api/admin/users?page=1"
```

or, for scripts, with the API key when `ADMIN_DASHBOARD_KEY` is set:

```bash
curl http://localhost:3000/api/admin/db-check -H "x-admin-key: YOUR_ADMIN_KEY"
curl "http://localhost:3000/api/admin/users?page=1" -H "x-admin-key: YOUR_ADMIN_KEY"
```

Responses: `db-check` returns `{ "latencyMs": 42, "status": "ok", "userCount": 3 }`; `users` returns `{ "page": 1, "pageSize": 10, "total": 3, "totalPages": 1, "users": [ ... ] }` (newest first; a page past the end returns the last page).

Errors: `401` `Not authenticated`, `401` `Invalid admin key`, `403` `Admin access required`, `500` `Database connection failed` / `Failed to load users`. `is_admin` is read from the database on every request.

### Error responses

Errors are JSON `{ "error": "message" }`.

| Status | Meaning |
| --- | --- |
| `400` | Invalid input or a business rule (wrong password, invalid code, duplicate account, ...) |
| `401` | Not signed in, invalid or expired token |
| `403` | `Cross-site request blocked` ([§14](#14-troubleshooting)) or not an admin |
| `405` | Wrong HTTP method (`Allow` header lists the right one) |
| `409` | Google account linking conflict |
| `429` | `Too many requests. Please try again later.` or the phone code cooldown; wait for `Retry-After` seconds |
| `500` | Unexpected server error with a generic message such as `Login failed`; details are only in the server logs |
| `503` | Google sign-in is not configured |

### Changes for existing API clients (mobile app)

- Access and refresh tokens now carry a session id (`sid`). Tokens issued before this version are rejected, so users have to sign in again once.
- The refresh token rotates on every `refresh-token` call: store the new one each time. Presenting an older token (more than 30 seconds after it was replaced) revokes the session.
- An invalid or expired refresh token now returns `401` (it used to surface as a `500` or `400`).
- `POST /api/auth/logout` exists; call it when the user signs out.
- `phone_number` is returned in E.164 for accounts created or normalized by this version; `phone_number`, `phone_country_code`, `country` and `continent` can be `null` (Google-only accounts).
- `register` needs only `email`, `password`, `phoneNumber`; the old full payload still works.
- Duplicate signup errors name the field (`An account with this email already exists`).
- Unexpected server errors return a generic message instead of database error text.
- Auth endpoints are rate limited: handle `429` and `Retry-After`.

## 8. Database notes

This backend uses these Supabase tables:

- `users`
- `phone_verification_tokens`
- `login_audit_log`
- `refresh_sessions` (new: one row per signed-in session)
- `account_recovery_tokens` (new: password reset and account lookup codes)
- `auth_rate_limits` (new: rate limit counters, used through the `check_rate_limit()` function)

### 8a. Apply the migration

Run `db/migrations/001_auth_system.sql` **once** per Supabase project: open the Supabase dashboard → SQL Editor → paste the whole file → Run. It runs in a single transaction and is idempotent (safe to run again). It:

- creates `refresh_sessions`, `account_recovery_tokens`, `auth_rate_limits` and the `check_rate_limit()` function
- adds `users.google_sub`
- makes `password_hash`, `phone_number`, `phone_country_code`, `country` and `continent` nullable (needed for Google-only accounts)
- enables row level security, without policies, on the new tables and on `users`, `phone_verification_tokens` and `login_audit_log`. This blocks direct table access with the publishable/anon key; the backend uses the secret (service role) key and is not affected.

Apply it **before** deploying this code. Without it, login and register return a 500 because `refresh_sessions` does not exist (register creates the user row first, so that account exists afterwards and can sign in once the migration is applied).

### 8b. Make the first admin

Sign up on the site (or with the API), then run in the Supabase SQL editor:

```sql
UPDATE users SET is_admin = true WHERE email = '<your email>';
```

Sign out and in again so the new access token carries the admin flag (`/admin` and `/api/admin/*` read `is_admin` from the database on every request; `/api/users/[id]` uses the flag in the access token).

### 8c. Timestamps

The three original tables use `TIMESTAMP` (without time zone) columns that hold UTC. Supabase returns them without a zone suffix, so always parse them with `parseDbTimestamp` from `lib/time.ts` when comparing or displaying them. The new tables use `TIMESTAMPTZ`.

## 9. Security behavior

- Passwords are hashed with `bcryptjs`
- JWTs are signed with separate access/refresh secrets and carry a session id; every session is a row in `refresh_sessions`
- Refresh tokens rotate on every refresh (30 second grace window for parallel requests); reusing an older token revokes the session
- Logout revokes the session (`allDevices` revokes all); a password reset revokes all sessions
- Web sessions use httpOnly cookies (`yt_access`, `yt_refresh`, `SameSite=Lax`, `Secure` in production); tokens are never returned in the body in cookie mode
- `/api/users/*` routes are protected by Next.js middleware (Bearer header or `yt_access` cookie). The middleware does not query the database, so a revoked session's access token keeps working there until it expires (`ACCESS_TOKEN_TTL`, 15 minutes by default)
- `/admin` and `/api/admin/*` require a signed-in user with `is_admin` (checked in the database); `x-admin-key` is an API-only fallback
- Failed logins are tracked in `login_audit_log`
- Accounts are locked for 15 minutes after 5 failed logins
- Phone OTPs are 6 digits, expire after 10 minutes and stop working after 5 wrong guesses; a new code can be requested after 60 seconds
- Reset and recovery codes are 6 digits, expire after 15 minutes, allow 5 attempts, only the newest works, at most 3 per account per 15 minutes; responses never reveal whether an account exists
- POST auth endpoints reject cross-site browser requests (`403` `Cross-site request blocked`): an `Origin` header must match the site or `ALLOWED_ORIGINS`. Requests without `Origin` (mobile app, curl) are allowed
- Security headers (`next.config.ts`): `Content-Security-Policy: frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`; `X-Powered-By` is off; `/api/*` responses are `Cache-Control: no-store` (`vercel.json`)
- Sensitive database fields like `password_hash` are never returned in API responses; unexpected errors return a generic message
- Development codes (`otpCode`, `devCode`, `devPreview`) are only returned outside production builds, or with `AUTH_EXPOSE_DEV_CODES=true` outside the Vercel production environment

Rate limits (`lib/rateLimit.ts`; fixed windows stored in `auth_rate_limits`, keyed by client IP from `x-real-ip` / `x-forwarded-for`; if the database check fails the request is allowed). Over the limit: `429` `Too many requests. Please try again later.` with `Retry-After`.

| Endpoint | Limit |
| --- | --- |
| `POST /api/auth/login` | 20 per 5 minutes per IP, and 10 per 5 minutes per identifier |
| `POST /api/auth/register` | 10 per hour per IP |
| `POST /api/auth/verify-phone` | 20 per 10 minutes per IP |
| `POST /api/auth/resend-otp` | 5 per hour per user (plus 60 seconds between codes) |
| `POST /api/auth/refresh-token` | 120 per 5 minutes per IP |
| `POST /api/auth/forgot-password` | 5 per 15 minutes per IP |
| `POST /api/auth/reset-password` | 10 per 15 minutes per IP |
| `POST /api/auth/recover-account` | 5 per 15 minutes per IP |
| `POST /api/auth/google` | 20 per 5 minutes per IP |
| `POST /api/auth/logout`, `GET /api/auth/session` | no limit |

## 10. Suggested production rollout order

1. Apply `db/migrations/001_auth_system.sql` to the production Supabase project ([§8a](#8a-apply-the-migration))
2. Configure Vercel environment variables ([§3](#3-environment-variables)); optionally set up Google sign-in ([§6a](#6a-google-sign-in-setup-optional))
3. Deploy backend to Vercel
4. Test `/api/health` and `/api/admin/db-check`
5. Sign up on `/signup`, make yourself admin ([§8b](#8b-make-the-first-admin)), sign in again and open `/admin`
6. Test `/api/auth/login`, `/api/auth/refresh-token`, `/api/auth/logout` and `/api/users/profile` with curl
7. Update the mobile app for the client changes in [§7](#changes-for-existing-api-clients-mobile-app) (store the rotated refresh token, call logout, handle `429`), then point it at the deployed URL

## 11. Web pages

| Page | Purpose |
| --- | --- |
| `/` | Redirects to `/home` when signed in, otherwise to `/login` |
| `/login` | Sign in with phone number, email or username and password; "Remember me" (on by default); Google button when configured; links to the recovery pages |
| `/signup` | Create an account (name, email, phone with country, password); signs in with cookies |
| `/verify-phone` | Enter the phone code, resend it, or skip for now. Outside production it shows the development code |
| `/forgot-password` | Request a reset code by email, phone or username |
| `/reset-password` | Enter the code and a new password; then back to `/login` |
| `/recover-account` | Find which username/email/phone belong to a contact |
| `/home` | Placeholder landing page after sign-in (account details, links, log out) |
| `/admin` | Admin dashboard: database check and paginated user list; requires `is_admin` (others are sent to `/home`) |

Signed-in visitors are sent from `/login` and `/signup` to `/home`; signed-out visitors are sent from `/home`, `/verify-phone` and `/admin` to `/login`. While email and SMS delivery are not connected, the pages tell visitors that codes cannot be sent yet; on production the signup page skips `/verify-phone` and goes straight to `/home`.

## 12. Testing the web login locally

1. Apply the migration to the Supabase project in `.env.local` ([§8a](#8a-apply-the-migration)) and run `npm run dev`.
2. Open `http://localhost:3000`; you are redirected to `/login`. Click the sign-up link.
3. Fill in the form, for example a Bangladeshi number `01712345678` with country Bangladesh. After submitting you land on `/verify-phone`, which shows "Development only: your verification code is …". The terminal running `npm run dev` also logs `[notify:sms] stub, not delivered. To …`.
4. Enter the code. You reach `/home`, which shows your account with the phone number in E.164 (`+8801712345678`).
5. Click "Log out"; you are back on `/login`.
6. Sign in with the email, the username, or the phone number in any format (`01712345678`, `+880 1712-345678`).
7. Log out, click "Forgot password?", enter your email. The `/reset-password` page shows the development code; set a new password. You return to `/login` with "Password updated. Sign in with your new password."; the old password no longer works.
8. Optional: make yourself admin ([§8b](#8b-make-the-first-admin)), sign in again and open `/admin`.
9. Optional: five wrong passwords lock the account for 15 minutes; many quick requests return `429`.

Codes are only shown because `npm run dev` is not a production build; a production deployment shows a "cannot be sent yet" notice instead.

## 13. Known limitations

- **No email or SMS provider.** `lib/notify.ts` is a stub: nothing is delivered. On the production deployment, phone verification codes and password reset codes do not reach users until a provider is wired into `lib/notify.ts`; the pages say so to visitors.
- No email verification flow (`email_verified` is only set by Google sign-in).
- No "change password while signed in"; no two-factor authentication.
- A revoked session's access token still works on `/api/users/*` until it expires (up to `ACCESS_TOKEN_TTL`, 15 minutes by default), because the middleware does not query the database.
- No automated test suite in the repository; the flows were checked manually.
- Google sign-in was verified with locally generated keys only, not with a real Google token and client.
- `/home` is a placeholder; the real page after sign-in is still to be decided.
- Next.js 16 deprecates `middleware.ts` in favour of `proxy.ts`; the migration is pending.

## 14. Troubleshooting

- **Login or register returns `500` (`Login failed` / `Registration failed`) on a new deployment**: the migration has not been applied, so `refresh_sessions` does not exist. Run `db/migrations/001_auth_system.sql` ([§8a](#8a-apply-the-migration)); the server log shows the database error.
- **`403` `Cross-site request blocked`**: a browser posted to an auth endpoint from another origin (or the `Origin` header does not match the host the request arrived on, for example behind a proxy that rewrites `Host`). Call the API from the same site, or add the other web origin to `ALLOWED_ORIGINS` (comma separated, e.g. `https://app.example.com`). Requests without an `Origin` header are not affected.
- **`429` `Too many requests. Please try again later.`**: wait for the `Retry-After` seconds ([§9](#9-security-behavior)).
- **`401` `Invalid or expired token` on `/api/users/*`**: the access token expired; call `/api/auth/refresh-token`. Tokens issued before this version are rejected; sign in again.
- **`401` `Invalid or expired refresh token`**: the session was revoked (logout, password reset, reuse of an old refresh token) or expired; sign in again.
- **`/admin` redirects to `/home`**: the account does not have `is_admin` ([§8b](#8b-make-the-first-admin)).
- **No Google button / `503` `Google sign-in is not configured`**: set `NEXT_PUBLIC_GOOGLE_CLIENT_ID` and redeploy ([§6a](#6a-google-sign-in-setup-optional)).
- **No verification or reset code arrives**: expected; see [§13](#13-known-limitations).
