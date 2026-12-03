import { createRemoteJWKSet, errors as joseErrors, jwtVerify } from "jose";
import type { JWTVerifyGetKey } from "jose";

import { deriveUsername, insertUser, recordLoginAttempt } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import { createServerSupabaseClient } from "@/lib/supabase";
import type { DatabaseUserRecord, Json } from "@/lib/types";
import { isAccountActive, isEmail, normalizeEmail } from "@/lib/users";

const GOOGLE_CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const MAX_CREDENTIAL_LENGTH = 8192;
const MAX_EMAIL_LENGTH = 120;
const MAX_NAME_LENGTH = 100;
const MAX_SIGN_IN_ATTEMPTS = 3;

export interface GoogleProfile {
  sub: string;
  email: string;
  givenName: string | null;
  familyName: string | null;
  picture: string | null;
}

export interface GoogleRequestMeta {
  ipAddress?: string;
  deviceInfo?: Json;
  continent?: string;
}

let googleKeys: JWTVerifyGetKey | undefined;

function getGoogleKeys(): JWTVerifyGetKey {
  googleKeys ??= createRemoteJWKSet(new URL(GOOGLE_CERTS_URL));

  return googleKeys;
}

function verificationFailed() {
  return new HttpError(401, "Google sign-in failed");
}

/** Accepted ID token audiences: the web client id plus the optional comma separated `GOOGLE_CLIENT_IDS`. */
export function getGoogleClientIds(): string[] {
  const ids = [process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "", ...(process.env.GOOGLE_CLIENT_IDS ?? "").split(",")]
    .map((id) => id.trim())
    .filter(Boolean);

  return [...new Set(ids)];
}

export function isGoogleSignInConfigured() {
  return getGoogleClientIds().length > 0;
}

function optionalString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * Verifies a Google ID token and returns the verified profile. Every failure is a
 * 401 "Google sign-in failed". `options.keys` replaces Google's key set (tests only).
 */
export async function verifyGoogleIdToken(idToken: string, options?: { keys?: JWTVerifyGetKey }): Promise<GoogleProfile> {
  const audience = getGoogleClientIds();

  if (audience.length === 0) {
    throw new HttpError(503, "Google sign-in is not configured");
  }

  if (typeof idToken !== "string" || !idToken || idToken.length > MAX_CREDENTIAL_LENGTH) {
    throw verificationFailed();
  }

  let payload: Record<string, unknown>;

  try {
    ({ payload } = await jwtVerify(idToken, options?.keys ?? getGoogleKeys(), {
      algorithms: ["RS256"],
      audience,
      issuer: GOOGLE_ISSUERS,
      requiredClaims: ["exp", "sub"],
    }));
  } catch (error) {
    // Problems fetching Google's keys are worth a log line; bad tokens are not.
    if (!(error instanceof joseErrors.JOSEError) || error instanceof joseErrors.JWKSTimeout) {
      console.error("Google ID token verification error", error);
    }

    throw verificationFailed();
  }

  const sub = optionalString(payload.sub);
  const email = optionalString(payload.email);
  const emailVerified = payload.email_verified === true || payload.email_verified === "true";

  if (!sub || !email || !emailVerified) {
    throw verificationFailed();
  }

  return {
    email,
    familyName: optionalString(payload.family_name),
    givenName: optionalString(payload.given_name),
    picture: optionalString(payload.picture),
    sub,
  };
}

function fitName(value: string | null) {
  if (!value || value.includes("\u0000")) {
    return null;
  }

  // VARCHAR limits count characters, so slice by code point rather than UTF-16 unit.
  return Array.from(value).slice(0, MAX_NAME_LENGTH).join("").trim() || null;
}

function httpsUrl(value: string | null) {
  if (!value) {
    return null;
  }

  try {
    return new URL(value).protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}

async function findUserBy(column: "email" | "google_sub", value: string): Promise<DatabaseUserRecord | null> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase.from("users").select("*").eq(column, value).maybeSingle();

  if (error) {
    throw error;
  }

  return data as DatabaseUserRecord | null;
}

/** Links the Google account unless another request changed the row first; null means "look again". */
async function linkGoogleAccount(user: DatabaseUserRecord, sub: string): Promise<DatabaseUserRecord | null> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase
    .from("users")
    .update({ google_sub: sub })
    .eq("user_id", user.user_id)
    .is("google_sub", null)
    .select("*")
    .maybeSingle();

  if (error) {
    if (error.code === "23505") {
      return null;
    }

    throw error;
  }

  return data as DatabaseUserRecord | null;
}

async function createGoogleUser(profile: GoogleProfile, email: string): Promise<DatabaseUserRecord | null> {
  try {
    return await insertUser(
      {
        email,
        email_verified: true,
        first_name: fitName(profile.givenName),
        google_sub: profile.sub,
        last_name: fitName(profile.familyName),
        profile_picture_url: httpsUrl(profile.picture),
        username: deriveUsername(email),
      },
      null,
    );
  } catch (error) {
    // A concurrent request may have created (or linked) the same account; resolve it again.
    if (error instanceof HttpError && error.status === 400) {
      const existing = (await findUserBy("google_sub", profile.sub)) ?? (await findUserBy("email", email));

      if (existing) {
        return null;
      }
    }

    throw error;
  }
}

async function resolveGoogleUser(profile: GoogleProfile, email: string): Promise<DatabaseUserRecord | null> {
  const linked = await findUserBy("google_sub", profile.sub);

  if (linked) {
    return linked;
  }

  const existing = await findUserBy("email", email);

  if (!existing) {
    return createGoogleUser(profile, email);
  }

  if (existing.google_sub && existing.google_sub !== profile.sub) {
    throw new HttpError(409, "This email is linked to a different Google account");
  }

  // Local emails are not verified yet, so linking an unverified account would let whoever
  // registered this address first (possibly not its owner) keep access with a known password.
  if (!existing.email_verified) {
    throw new HttpError(409, "An account with this email already exists. Sign in with your password instead.");
  }

  if (!isAccountActive(existing) || existing.google_sub === profile.sub) {
    return existing;
  }

  return linkGoogleAccount(existing, profile.sub);
}

/** Finds, links, or creates the user for a verified Google profile and records the login. */
export async function signInWithGoogleProfile(profile: GoogleProfile, requestMeta?: GoogleRequestMeta): Promise<DatabaseUserRecord> {
  const email = normalizeEmail(profile.email);

  if (!isEmail(email) || email.length > MAX_EMAIL_LENGTH) {
    throw new HttpError(400, "This Google account's email address cannot be used");
  }

  let user: DatabaseUserRecord | null = null;

  for (let attempt = 0; !user && attempt < MAX_SIGN_IN_ATTEMPTS; attempt += 1) {
    user = await resolveGoogleUser(profile, email);
  }

  if (!user) {
    throw new Error("Could not resolve the Google account after concurrent updates");
  }

  if (!isAccountActive(user)) {
    await recordLoginAttempt(user.user_id, false, "inactive_account", requestMeta?.ipAddress, requestMeta?.deviceInfo, requestMeta?.continent).catch(() => undefined);
    throw new HttpError(400, "Account is inactive");
  }

  const lastLogin = new Date().toISOString();
  const supabase = createServerSupabaseClient();
  const { error } = await supabase.from("users").update({ last_login: lastLogin }).eq("user_id", user.user_id);

  if (error) {
    throw error;
  }

  await recordLoginAttempt(user.user_id, true, null, requestMeta?.ipAddress, requestMeta?.deviceInfo, requestMeta?.continent).catch(() => undefined);

  return { ...user, last_login: lastLogin };
}
