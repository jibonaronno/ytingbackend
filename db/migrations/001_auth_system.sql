-- 001_auth_system.sql
--
-- Auth system schema: rotating refresh-token sessions, account recovery codes,
-- DB-backed rate limiting, Google sign-in support on users, and row level
-- security on all auth tables.
--
-- How to run: paste the whole file into the Supabase SQL editor and run it.
-- The script is idempotent and runs in a single transaction, so it is safe to
-- run more than once; on any error nothing is applied.

BEGIN;

-- ---------------------------------------------------------------------------
-- users: Google sign-in and optional password/phone/location
-- ---------------------------------------------------------------------------

ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub
  ON users (google_sub)
  WHERE google_sub IS NOT NULL;

-- Google-only accounts have no password, phone, or location.
-- Existing UNIQUE constraints are unchanged (NULLs never conflict).
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ALTER COLUMN phone_number DROP NOT NULL;
ALTER TABLE users ALTER COLUMN phone_country_code DROP NOT NULL;
ALTER TABLE users ALTER COLUMN country DROP NOT NULL;
ALTER TABLE users ALTER COLUMN continent DROP NOT NULL;

-- ---------------------------------------------------------------------------
-- refresh_sessions: one row per device session
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS refresh_sessions (
  session_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  -- SHA-256 hex of the current refresh token id
  token_hash TEXT NOT NULL,
  -- hash of the token it replaced, accepted for a short grace window
  previous_token_hash TEXT,
  rotated_at TIMESTAMPTZ,
  remember BOOLEAN NOT NULL DEFAULT TRUE,
  user_agent TEXT,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_refresh_sessions_token_hash
  ON refresh_sessions (token_hash);

CREATE INDEX IF NOT EXISTS idx_refresh_sessions_previous_token_hash
  ON refresh_sessions (previous_token_hash);

CREATE INDEX IF NOT EXISTS idx_refresh_sessions_user_id
  ON refresh_sessions (user_id);

-- ---------------------------------------------------------------------------
-- account_recovery_tokens: password reset / account lookup codes
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS account_recovery_tokens (
  token_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('password_reset', 'account_lookup')),
  channel TEXT NOT NULL CHECK (channel IN ('email', 'sms')),
  code_hash TEXT NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_account_recovery_tokens_user_purpose_created
  ON account_recovery_tokens (user_id, purpose, created_at DESC);

-- ---------------------------------------------------------------------------
-- auth_rate_limits + check_rate_limit(): fixed-window rate limiting
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS auth_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  window_start TIMESTAMPTZ NOT NULL DEFAULT now(),
  hit_count INT NOT NULL DEFAULT 0
);

DROP FUNCTION IF EXISTS public.check_rate_limit(TEXT, INT, INT);

-- Records one hit for p_key and reports whether it is within p_limit hits per
-- p_window_seconds. The single upsert makes it atomic under concurrency.
-- Occasionally also deletes buckets that have been idle for days.
CREATE FUNCTION public.check_rate_limit(p_key TEXT, p_limit INT, p_window_seconds INT)
RETURNS TABLE (allowed BOOLEAN, retry_after_seconds INT)
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_window INTERVAL;
  v_window_start TIMESTAMPTZ;
  v_hit_count INT;
BEGIN
  IF p_key IS NULL OR p_limit IS NULL OR p_window_seconds IS NULL OR p_window_seconds <= 0 THEN
    RAISE EXCEPTION 'check_rate_limit: p_key, p_limit and a positive p_window_seconds are required';
  END IF;

  v_window := make_interval(secs => p_window_seconds);

  INSERT INTO auth_rate_limits AS r (bucket_key, window_start, hit_count)
  VALUES (p_key, v_now, 1)
  ON CONFLICT (bucket_key) DO UPDATE
    SET
      window_start = CASE WHEN r.window_start + v_window <= v_now THEN v_now ELSE r.window_start END,
      hit_count = CASE WHEN r.window_start + v_window <= v_now THEN 1 ELSE r.hit_count + 1 END
  RETURNING r.window_start, r.hit_count INTO v_window_start, v_hit_count;

  -- About 1 call in 100 deletes stale buckets. Callers use windows of at most one day
  -- (the app uses at most one hour), so a bucket that started more than two days ago
  -- ended more than a day ago. A longer window would only see its bucket reset early.
  IF random() < 0.01 THEN
    DELETE FROM auth_rate_limits
    WHERE window_start < v_now - INTERVAL '2 days';
  END IF;

  allowed := v_hit_count <= p_limit;

  IF allowed THEN
    retry_after_seconds := 0;
  ELSE
    retry_after_seconds := GREATEST(
      1,
      CEIL(EXTRACT(EPOCH FROM (v_window_start + v_window - v_now)))::INT
    );
  END IF;

  RETURN NEXT;
END;
$$;

-- Supabase exposes public functions to anon/authenticated via its REST API by
-- default; only the backend (service_role) may call this one.
REVOKE ALL ON FUNCTION public.check_rate_limit(TEXT, INT, INT) FROM PUBLIC;

DO $$
DECLARE
  v_role TEXT;
BEGIN
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.check_rate_limit(TEXT, INT, INT) FROM %I', v_role);
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.check_rate_limit(TEXT, INT, INT) TO service_role';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- Row level security on new tables (no policies: service role only)
-- ---------------------------------------------------------------------------

ALTER TABLE refresh_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_recovery_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_rate_limits ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Row level security on EXISTING tables
--
-- Enables RLS with no policies on users, phone_verification_tokens and
-- login_audit_log. This blocks all direct table access with the
-- publishable/anon key (and authenticated users); the backend uses the
-- service role key, which bypasses RLS, so it is unaffected. Remove this
-- section if another client depends on direct access to these tables.
-- ---------------------------------------------------------------------------

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE phone_verification_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE login_audit_log ENABLE ROW LEVEL SECURITY;

COMMIT;
