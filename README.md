# ytingbackend

Vercel-ready Next.js backend for the Yting mobile app, with a web login on top. Data lives in Supabase.

- REST API for the mobile app: registration, login by email, phone or username, phone verification, rotating refresh tokens, logout, and protected user endpoints
- Web pages: login, signup, phone verification, forgot/reset password, account lookup, a placeholder home page, and an admin dashboard for `is_admin` users
- Cookie sessions for the web (httpOnly, server-side session table) alongside token mode for the app
- Optional Google sign-in
- Rate limits, cross-site request blocking, and security headers
- Email and SMS delivery is **not connected yet**, so codes do not reach users in production

Before deploying, run `db/migrations/001_auth_system.sql` in Supabase. See [instructionA.md](./instructionA.md) for setup, deployment, the API reference, and testing instructions.
