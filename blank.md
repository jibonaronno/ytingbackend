**Task completed:**

The login system is built and passes every check I could run locally, but it has not been run against your real Supabase project, because the migration there is still not applied. Nothing is committed, pushed or deployed; all changes are in the working tree on `main`.

## What you need to do

1. **Run `001_auth_system.sql` in the Supabase SQL editor before deploying.** Without it, login and signup return a 500, because the session table doesn't exist. The script is safe to run twice. It also turns on row level security for `users`, `phone_verification_tokens` and `login_audit_log`, which blocks direct table access with the publishable key.
2. **Make yourself admin** after signing up, otherwise nobody can open `/admin`: `UPDATE users SET is_admin = true WHERE email = '<your email>';`
3. **Create a Google OAuth web client** and set `NEXT_PUBLIC_GOOGLE_CLIENT_ID` locally and in Vercel. The Google button stays hidden until then.

## What was built

- **Landing page:** `/` goes to `/home` if you are signed in, otherwise to `/login`.
- **Login:** one field for phone number or email, password, "Remember me", a Google button, and links to signup and recovery.
- **Signup:** first name, last name, email, country, phone and password. Username, country and continent are derived, and phone numbers are stored in international format.
- **Recovery:** `/forgot-password`, `/reset-password` (6-digit code) and `/recover-account` for people who forgot which email or phone they used.
- **Auto login:** httpOnly cookies with rotating refresh tokens, plus real logout (one device or all).
- **After login:** `/home` is a placeholder page. `/admin` holds the dashboard and requires an admin login; the pasted admin key is gone from the UI.
- **Protection:** rate limits on the auth endpoints, cross-site request blocking, a 5-attempt limit on phone codes, and security headers.
- **Docs:** `instructionA.md`, `CLAUDE.md`, `README.md` and `.env.example` are updated.

All 10 delegated steps ran on Opus 5.5 at medium effort, as you asked. I wrote three small shared modules and a few fixes myself.

## How it was checked

Your database was never written to; it still has 0 users. Docker wasn't running, so I tested against an in-memory Postgres with a small stand-in for Supabase's REST layer that I wrote. The SQL and schema are real Postgres; the REST translation is mine, so a first run on real Supabase is still needed.

- **Migration:** applies cleanly twice, leaves existing rows alone, and blocks the publishable key.
- **API, development mode:** 146 of 146 checks pass. They cover signup, login by email and phone, auto login, token rotation, logout, lockout, password reset, account lookup, rate limits, the admin gate and the mobile token contract.
- **API, production build:** 41 of 41 pass. Cookies are `Secure`, and no codes appear in responses or logs.
- **Browser:** I ran signup → phone verification → logout → forgot/reset → login → admin dashboard by hand.
- **Final state:** lint, typecheck and build pass.

Not verified: Google sign-in with a real Google account. Token checking was tested with locally generated keys only.

## Things to know

- **Recovery codes do not reach users in production yet.** You chose to stub email and SMS, so reset codes and phone codes are created but never delivered. The recovery pages say so to visitors, and signup skips the phone verification step when no code can be delivered. In local development the code is shown on the page.
- **Google sign-in does not link to an existing password account** (it returns a 409 asking the person to use their password). This differs from the plan. Emails are never verified in this app, so auto-linking would let someone who registered another person's address first take over the account.
- **Changes mobile API clients will notice:**
  - `phone_number` comes back in international format.
  - Phone and country fields can be null for Google-only accounts.
  - An invalid refresh token now returns 401.
  - Tokens issued by the old code are rejected.
- **After logout, an access token still works on `/api/users/*` for up to 15 minutes**, because that check does not query the database. Pages, `/api/auth/session` and the admin APIs do check.
- **The committed JWT secrets and service role key are still not rotated.** This matters more now, since anyone holding them can forge a valid session.
- **Fixed along the way:** on this UTC+9 machine, code expiry and account lockouts were being read 9 hours off. That is corrected.
- **Added:** one dependency, `libphonenumber-js`.

The test scripts are in the session folder under `files/pgtest`, outside the repo.
