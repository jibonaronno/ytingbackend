import { createHmac, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";

import { getEnv } from "@/lib/env";
import { HttpError } from "@/lib/errors";
import { guessCountryIso } from "@/lib/geo";
import { maskEmail, maskPhone, sendEmail, sendSms, shouldExposeDevCodes } from "@/lib/notify";
import { generateOtpCode } from "@/lib/otp";
import { assertValidPassword, hashPassword } from "@/lib/password";
import { revokeAllUserSessions } from "@/lib/session";
import { createServerSupabaseClient } from "@/lib/supabase";
import type { AccountRecoveryTokenRecord, DatabaseUserRecord, RecoveryChannel, RecoveryPurpose } from "@/lib/types";
import { findUserByIdentifier, isAccountActive, isEmail } from "@/lib/users";

export const RECOVERY_CODE_LENGTH = 6;
export const RECOVERY_CODE_TTL_MINUTES = 15;
export const RECOVERY_MAX_ATTEMPTS = 5;
export const RECOVERY_MAX_REQUESTS = 3;
export const RECOVERY_REQUEST_WINDOW_MINUTES = 15;

const RESET_REQUESTED_MESSAGE = "If an account matches, a reset code has been sent.";
const RESET_DONE_MESSAGE = "Password updated. You can now sign in.";
const LOOKUP_MESSAGE = "If an account matches, we sent its sign-in details to that contact.";
const INVALID_CODE = "Invalid or expired code";
const LOOKUP_PLACEHOLDER_HASH = "account_lookup";

export interface RecoveryRequestInput {
  identifier: string;
  countryIso?: string | null;
}

export interface ResetPasswordInput {
  identifier: string;
  code: string;
  newPassword: string;
  countryIso?: string | null;
}

export interface PasswordResetRequestResult {
  message: string;
  channel: RecoveryChannel;
  expiresInMinutes: number;
  devCode?: string;
}

export interface ResetPasswordResult {
  message: string;
}

export interface AccountLookupPreview {
  username: string;
  email: string;
  phone: string | null;
}

export interface AccountLookupResult {
  message: string;
  channel: RecoveryChannel;
  devPreview?: AccountLookupPreview;
}

function toText(value: unknown) {
  return typeof value === "string" ? value : typeof value === "number" && Number.isFinite(value) ? String(value) : "";
}

/** Reads string fields from a request body that may be missing, a JSON string or a non-object. */
export function readBodyFields<K extends string>(body: unknown, keys: readonly K[]): Record<K, string> {
  let source: unknown = body;

  if (typeof source === "string") {
    try {
      source = JSON.parse(source);
    } catch {
      source = null;
    }
  }

  const record = typeof source === "object" && source !== null && !Array.isArray(source) ? (source as Record<string, unknown>) : {};

  return Object.fromEntries(keys.map((key) => [key, toText(record[key])])) as Record<K, string>;
}

/** The body's two-letter `countryIso` when given, else a guess from the request headers. */
export function resolveCountryIso(value: string, req: IncomingMessage) {
  const trimmed = value.trim();

  return /^[A-Za-z]{2}$/.test(trimmed) ? trimmed.toUpperCase() : guessCountryIso(req);
}

type IdentifierKind = "email" | "phone" | "username";

function classifyIdentifier(identifier: string): IdentifierKind {
  if (isEmail(identifier)) {
    return "email";
  }

  // Digits with common separators ("+82 10-1234-5678", "(555) 123 4567").
  const compact = identifier.replace(/[\s().-]/g, "");

  return /^\+?\d{6,20}$/.test(compact) ? "phone" : "username";
}

function channelFor(kind: IdentifierKind): RecoveryChannel {
  return kind === "phone" ? "sms" : "email";
}

function requireText(value: string | undefined | null, field: string) {
  const trimmed = typeof value === "string" ? value.trim() : "";

  if (!trimmed) {
    throw new HttpError(400, `${field} is required`);
  }

  return trimmed;
}

function hashCode(userId: string, purpose: RecoveryPurpose, code: string) {
  return createHmac("sha256", getEnv().JWT_SECRET).update(`recovery:${purpose}:${userId}:${code}`).digest("hex");
}

function hashesEqual(a: string, b: string) {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");

  return left.length === right.length && timingSafeEqual(left, right);
}

async function findActiveUser(identifier: string, countryIso?: string | null) {
  const user = await findUserByIdentifier(identifier, { countryIso: countryIso ?? null });

  return user && isAccountActive(user) ? user : null;
}

async function isOverRequestLimit(userId: string, purpose: RecoveryPurpose) {
  const supabase = createServerSupabaseClient();
  const since = new Date(Date.now() - RECOVERY_REQUEST_WINDOW_MINUTES * 60 * 1000).toISOString();
  const { count, error } = await supabase
    .from("account_recovery_tokens")
    .select("token_id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("purpose", purpose)
    .gte("created_at", since);

  if (error) {
    throw error;
  }

  return (count ?? 0) >= RECOVERY_MAX_REQUESTS;
}

// Delivery is best effort: a failure must not change what the caller sees.
async function deliver(channel: RecoveryChannel, to: string, subject: string, text: string) {
  try {
    if (channel === "sms") {
      await sendSms({ text, to });
    } else {
      await sendEmail({ subject, text, to });
    }
  } catch {
    console.error(`[recovery] ${channel} delivery failed`);
  }
}

function contactFor(user: DatabaseUserRecord, channel: RecoveryChannel) {
  return channel === "sms" ? user.phone_number : user.email;
}

export async function requestPasswordReset(input: RecoveryRequestInput): Promise<PasswordResetRequestResult> {
  const identifier = requireText(input.identifier, "identifier");
  const channel = channelFor(classifyIdentifier(identifier));
  const result: PasswordResetRequestResult = {
    channel,
    expiresInMinutes: RECOVERY_CODE_TTL_MINUTES,
    message: RESET_REQUESTED_MESSAGE,
  };

  const user = await findActiveUser(identifier, input.countryIso);
  const to = user ? contactFor(user, channel) : null;

  if (!user || !to || (await isOverRequestLimit(user.user_id, "password_reset"))) {
    return result;
  }

  const supabase = createServerSupabaseClient();
  const now = new Date();
  const { error: expireError } = await supabase
    .from("account_recovery_tokens")
    .update({ used_at: now.toISOString() })
    .eq("user_id", user.user_id)
    .eq("purpose", "password_reset")
    .is("used_at", null);

  if (expireError) {
    throw expireError;
  }

  const code = generateOtpCode(RECOVERY_CODE_LENGTH);
  const { error: insertError } = await supabase.from("account_recovery_tokens").insert({
    channel,
    code_hash: hashCode(user.user_id, "password_reset", code),
    expires_at: new Date(now.getTime() + RECOVERY_CODE_TTL_MINUTES * 60 * 1000).toISOString(),
    purpose: "password_reset",
    user_id: user.user_id,
  });

  if (insertError) {
    throw insertError;
  }

  await deliver(
    channel,
    to,
    "Your password reset code",
    `Your password reset code is ${code}. It expires in ${RECOVERY_CODE_TTL_MINUTES} minutes. If you did not ask for it, ignore this message.`,
  );

  return shouldExposeDevCodes() ? { ...result, devCode: code } : result;
}

async function getLatestToken(userId: string, purpose: RecoveryPurpose): Promise<AccountRecoveryTokenRecord | null> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase
    .from("account_recovery_tokens")
    .select("*")
    .eq("user_id", userId)
    .eq("purpose", purpose)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data as AccountRecoveryTokenRecord | null;
}

function isTokenUsable(token: AccountRecoveryTokenRecord | null): token is AccountRecoveryTokenRecord {
  return Boolean(
    token && !token.used_at && token.attempts < RECOVERY_MAX_ATTEMPTS && new Date(token.expires_at).getTime() > Date.now(),
  );
}

/**
 * Reserves one attempt on the newest live code before the guess is compared, so that
 * parallel guesses can never evaluate more than RECOVERY_MAX_ATTEMPTS codes in total.
 */
async function reserveAttempt(userId: string): Promise<AccountRecoveryTokenRecord | null> {
  const supabase = createServerSupabaseClient();

  // Each lost compare-and-swap means another attempt was consumed, so this loop is bounded.
  for (let tries = 0; tries <= RECOVERY_MAX_ATTEMPTS; tries += 1) {
    const token = await getLatestToken(userId, "password_reset");

    if (!isTokenUsable(token)) {
      return null;
    }

    const { data, error } = await supabase
      .from("account_recovery_tokens")
      .update({ attempts: token.attempts + 1 })
      .eq("token_id", token.token_id)
      .eq("attempts", token.attempts)
      .is("used_at", null)
      .select("token_id");

    if (error) {
      throw error;
    }

    if (data && data.length > 0) {
      return token;
    }
  }

  return null;
}

export async function resetPassword(input: ResetPasswordInput): Promise<ResetPasswordResult> {
  const identifier = requireText(input.identifier, "identifier");
  const code = requireText(input.code, "code");
  const newPassword = input.newPassword;

  assertValidPassword(newPassword);

  const user = await findActiveUser(identifier, input.countryIso);
  const token = user ? await reserveAttempt(user.user_id) : null;

  if (!user || !token || !hashesEqual(hashCode(user.user_id, "password_reset", code), token.code_hash)) {
    throw new HttpError(400, INVALID_CODE);
  }

  const passwordHash = await hashPassword(newPassword);
  const supabase = createServerSupabaseClient();
  const now = new Date().toISOString();
  const { data: claimed, error: claimError } = await supabase
    .from("account_recovery_tokens")
    .update({ used_at: now })
    .eq("token_id", token.token_id)
    .is("used_at", null)
    .select("token_id");

  if (claimError) {
    throw claimError;
  }

  if (!claimed || claimed.length === 0) {
    throw new HttpError(400, INVALID_CODE);
  }

  const { error: updateError } = await supabase
    .from("users")
    .update({
      account_locked_until: null,
      failed_login_attempts: 0,
      password_hash: passwordHash,
      updated_at: now,
    })
    .eq("user_id", user.user_id);

  if (updateError) {
    throw updateError;
  }

  await revokeAllUserSessions(user.user_id);

  return { message: RESET_DONE_MESSAGE };
}

export async function requestAccountLookup(input: RecoveryRequestInput): Promise<AccountLookupResult> {
  const identifier = requireText(input.identifier, "identifier");
  const kind = classifyIdentifier(identifier);
  const channel = channelFor(kind);
  const result: AccountLookupResult = { channel, message: LOOKUP_MESSAGE };

  if (kind === "username") {
    return result;
  }

  const user = await findActiveUser(identifier, input.countryIso);
  const to = user ? contactFor(user, channel) : null;

  if (!user || !to || (await isOverRequestLimit(user.user_id, "account_lookup"))) {
    return result;
  }

  const now = new Date().toISOString();
  const supabase = createServerSupabaseClient();
  const { error } = await supabase.from("account_recovery_tokens").insert({
    channel,
    code_hash: LOOKUP_PLACEHOLDER_HASH,
    expires_at: now,
    purpose: "account_lookup",
    used_at: now,
    user_id: user.user_id,
  });

  if (error) {
    throw error;
  }

  const preview: AccountLookupPreview = {
    email: maskEmail(user.email),
    phone: user.phone_number ? maskPhone(user.phone_number) : null,
    username: user.username,
  };
  const otherContact = channel === "sms" ? `Email: ${preview.email}` : `Phone: ${preview.phone ?? "none on file"}`;

  await deliver(
    channel,
    to,
    "Your account sign-in details",
    `Your username is ${user.username}. ${otherContact}. You can sign in with your username, email or phone number.`,
  );

  return shouldExposeDevCodes() ? { ...result, devPreview: preview } : result;
}
