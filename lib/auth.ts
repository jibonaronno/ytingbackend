import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import type { NextApiRequest } from "next";

import { HttpError } from "@/lib/errors";
import { getContinent, getCountryName } from "@/lib/geo";
import { sendSms, shouldExposeDevCodes } from "@/lib/notify";
import { generateOtpCode, getOtpExpiryDate } from "@/lib/otp";
import { assertValidPassword, hashPassword, verifyPassword } from "@/lib/password";
import { looksLikePhone, parsePhone } from "@/lib/phone";
import { getSessionMeta } from "@/lib/session";
import { createServerSupabaseClient } from "@/lib/supabase";
import { parseDbTimestamp } from "@/lib/time";
import type {
  DatabaseUserRecord,
  Json,
  LoginPayload,
  RegisterPayload,
  VerifyPhonePayload,
} from "@/lib/types";
import { findUserByIdentifier, isAccountActive, isEmail, normalizeEmail, normalizeUsername, sanitizeUser } from "@/lib/users";

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const ACCOUNT_LOCK_MINUTES = 15;
const OTP_TTL_MINUTES = 10;
const OTP_RESEND_COOLDOWN_SECONDS = 60;
const MAX_PHONE_CODE_ATTEMPTS = 5;
const TOO_MANY_PHONE_CODE_ATTEMPTS = "Too many incorrect attempts. Request a new code.";

const MAX_EMAIL_LENGTH = 120;
const MAX_USERNAME_LENGTH = 50;
const MAX_NAME_LENGTH = 100;
const MAX_COUNTRY_LENGTH = 100;
const MAX_CONTINENT_LENGTH = 50;
const MIN_DERIVED_USERNAME_LENGTH = 3;
const MAX_DERIVED_USERNAME_LENGTH = 30;
const DERIVED_USERNAME_ATTEMPTS = 4;

const GENERIC_DUPLICATE_MESSAGE = "A user with the same email, username, or phone number already exists";

type DuplicateField = "email" | "phone_number" | "username";

const DUPLICATE_MESSAGES: Record<DuplicateField, string> = {
  email: "An account with this email already exists",
  phone_number: "An account with this phone number already exists",
  username: "An account with this username already exists",
};

export interface PhoneVerificationStatus {
  /** Null when the code could not be stored; the user can request a new one. */
  expiresAt: string | null;
  /** False when no SMS provider delivered the code (always, until one is configured). */
  delivered: boolean;
  otpCode?: string;
  phoneVerified: boolean;
}

function optionalText(value: unknown, field: string, maxLength?: number): string | null {
  if (value === undefined || value === null) {
    return null;
  }

  if (typeof value !== "string") {
    throw new HttpError(400, `${field} must be a string`);
  }

  const trimmed = value.trim();

  if (maxLength !== undefined && trimmed.length > maxLength) {
    throw new HttpError(400, `${field} must be at most ${maxLength} characters long`);
  }

  return trimmed || null;
}

function stringHint(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function validateRegistrationPayload(payload: RegisterPayload) {
  const hasText = (value: unknown) => typeof value === "string" && value.trim() !== "";

  if (!payload || !hasText(payload.email) || !hasText(payload.password) || !hasText(payload.phoneNumber)) {
    throw new HttpError(400, "email, password, and phoneNumber are required");
  }

  const email = normalizeEmail(payload.email);

  if (email.length > MAX_EMAIL_LENGTH) {
    throw new HttpError(400, `Email must be at most ${MAX_EMAIL_LENGTH} characters long`);
  }

  if (!isEmail(email)) {
    throw new HttpError(400, "A valid email address is required");
  }

  assertValidPassword(payload.password);

  const username = optionalText(payload.username, "username", MAX_USERNAME_LENGTH);
  const phone = parsePhone(payload.phoneNumber, {
    callingCode: stringHint(payload.phoneCountryCode),
    countryIso: stringHint(payload.countryIso),
  });

  if (!phone) {
    throw new HttpError(400, "A valid phone number is required");
  }

  const country = optionalText(payload.country, "country", MAX_COUNTRY_LENGTH) ?? (phone.countryIso ? getCountryName(phone.countryIso) : null);
  const continent = optionalText(payload.continent, "continent", MAX_CONTINENT_LENGTH) ?? (phone.countryIso ? getContinent(phone.countryIso) : null);

  return {
    continent,
    country,
    dateOfBirth: optionalText(payload.dateOfBirth, "dateOfBirth"),
    email,
    firstName: optionalText(payload.firstName, "firstName", MAX_NAME_LENGTH),
    gender: optionalText(payload.gender, "gender"),
    lastName: optionalText(payload.lastName, "lastName", MAX_NAME_LENGTH),
    phone,
    preferredLanguage: optionalText(payload.preferredLanguage, "preferredLanguage") ?? "en",
    timezone: optionalText(payload.timezone, "timezone"),
    username: username ? normalizeUsername(username) : null,
  };
}

export function deriveUsername(email: string) {
  const localPart = email.split("@")[0].toLowerCase().replace(/[^a-z0-9._]/g, "");
  const trimmed = localPart.replace(/^[._]+/, "").slice(0, MAX_DERIVED_USERNAME_LENGTH).replace(/[._]+$/, "");

  // Short or all-digit names would be unusable at login (digits are looked up as phone numbers).
  if (trimmed.length < MIN_DERIVED_USERNAME_LENGTH || looksLikePhone(trimmed)) {
    return `user${trimmed}`.slice(0, MAX_DERIVED_USERNAME_LENGTH);
  }

  return trimmed;
}

function withRandomSuffix(username: string) {
  return `${username}_${randomInt(36 ** 4).toString(36).padStart(4, "0")}`;
}

function getDuplicateField(error: { message?: string; details?: string }): DuplicateField | null {
  const source = error.details?.match(/Key \(([^)]+)\)/)?.[1] ?? error.message?.match(/constraint "([^"]+)"/)?.[1] ?? "";

  return (["phone_number", "username", "email"] as const).find((field) => source.includes(field)) ?? null;
}

/**
 * Inserts the user row. A derived username that is taken is retried with a random
 * suffix; a username the client chose is reported as a duplicate instead.
 */
export async function insertUser(row: Partial<DatabaseUserRecord> & { username: string }, requestedUsername: string | null): Promise<DatabaseUserRecord> {
  const supabase = createServerSupabaseClient();

  for (let attempt = 0; ; attempt += 1) {
    const username = attempt === 0 ? row.username : withRandomSuffix(row.username);
    const { data, error } = await supabase
      .from("users")
      .insert({ ...row, username })
      .select("*")
      .single();

    if (!error) {
      return data as DatabaseUserRecord;
    }

    if (error.code !== "23505") {
      throw error;
    }

    const field = getDuplicateField(error);

    if (field === "username" && !requestedUsername) {
      if (attempt + 1 < DERIVED_USERNAME_ATTEMPTS) {
        continue;
      }

      throw new HttpError(400, "A generated username already exists; please choose a username");
    }

    throw new HttpError(400, field ? DUPLICATE_MESSAGES[field] : GENERIC_DUPLICATE_MESSAGE);
  }
}

async function storePhoneCode(userId: string, otpCode: string) {
  const supabase = createServerSupabaseClient();
  const expiresAt = getOtpExpiryDate(OTP_TTL_MINUTES).toISOString();
  const { error } = await supabase.from("phone_verification_tokens").insert({
    expires_at: expiresAt,
    otp_code: otpCode,
    user_id: userId,
  });

  if (error) {
    throw error;
  }

  return expiresAt;
}

async function sendPhoneCode(phoneNumber: string, otpCode: string) {
  const result = await sendSms({
    text: `Your Yting verification code is ${otpCode}. It expires in ${OTP_TTL_MINUTES} minutes.`,
    to: phoneNumber,
  });

  return result.delivered;
}

export async function recordLoginAttempt(userId: string, success: boolean, failureReason: string | null, ipAddress?: string, deviceInfo?: Json, continent?: string) {
  const supabase = createServerSupabaseClient();

  await supabase.from("login_audit_log").insert({
    continent: continent ?? null,
    device_info: deviceInfo ?? null,
    failure_reason: failureReason,
    ip_address: ipAddress ?? null,
    success,
    user_id: userId,
  });
}

async function handleFailedLogin(user: DatabaseUserRecord, failureReason: string, ipAddress?: string, deviceInfo?: Json, continent?: string) {
  const attempts = (user.failed_login_attempts ?? 0) + 1;
  const shouldLock = attempts >= MAX_FAILED_LOGIN_ATTEMPTS;
  const lockedUntil = shouldLock ? new Date(Date.now() + ACCOUNT_LOCK_MINUTES * 60 * 1000).toISOString() : null;
  const supabase = createServerSupabaseClient();

  await supabase
    .from("users")
    .update({
      account_locked_until: lockedUntil,
      failed_login_attempts: attempts,
    })
    .eq("user_id", user.user_id);

  await recordLoginAttempt(user.user_id, false, failureReason, ipAddress, deviceInfo, continent).catch(() => undefined);
}

/**
 * Creates the account and a phone verification code. A national-format phone number
 * needs `countryIso` or `phoneCountryCode` (the register route fills `countryIso` from the request when both are missing).
 */
export async function registerUser(payload: RegisterPayload): Promise<{ user: DatabaseUserRecord; phoneVerification: PhoneVerificationStatus }> {
  const input = validateRegistrationPayload(payload);
  const otpCode = generateOtpCode();
  const passwordHash = await hashPassword(payload.password);
  const row = {
    continent: input.continent,
    country: input.country,
    date_of_birth: input.dateOfBirth,
    email: input.email,
    first_name: input.firstName,
    gender: input.gender,
    last_name: input.lastName,
    metadata: payload.metadata ?? null,
    password_hash: passwordHash,
    phone_country_code: input.phone.callingCode,
    phone_number: input.phone.e164,
    phone_verification_attempts: 0,
    phone_verification_token: otpCode,
    preferred_language: input.preferredLanguage,
    timezone: input.timezone,
    username: input.username ?? deriveUsername(input.email),
  };

  const user = await insertUser(row, input.username);

  // The account exists from here on; a missing code can be requested again via resend-otp.
  let expiresAt: string | null = null;
  let delivered = false;

  try {
    expiresAt = await storePhoneCode(user.user_id, otpCode);
    delivered = await sendPhoneCode(input.phone.e164, otpCode);
  } catch (error) {
    console.error("Failed to issue the phone verification code after registration", error);
  }

  return {
    phoneVerification: {
      delivered,
      expiresAt,
      otpCode: expiresAt && shouldExposeDevCodes() ? otpCode : undefined,
      phoneVerified: user.phone_verified,
    },
    user,
  };
}

export async function authenticateUser(payload: LoginPayload, requestMeta?: { ipAddress?: string; deviceInfo?: Json; continent?: string }): Promise<DatabaseUserRecord> {
  if (!payload || typeof payload.identifier !== "string" || !payload.identifier.trim() || typeof payload.password !== "string" || !payload.password) {
    throw new HttpError(400, "identifier and password are required");
  }

  const user = await findUserByIdentifier(payload.identifier, { countryIso: stringHint(payload.countryIso) });

  if (!user) {
    // Pay for one bcrypt comparison so response time does not reveal whether the account exists.
    await verifyPassword(payload.password, null);
    throw new HttpError(400, "Invalid credentials");
  }

  if (!isAccountActive(user)) {
    await recordLoginAttempt(user.user_id, false, "inactive_account", requestMeta?.ipAddress, payload.deviceInfo, payload.continent ?? requestMeta?.continent).catch(() => undefined);
    throw new HttpError(400, "Account is inactive");
  }

  const lockedUntil = parseDbTimestamp(user.account_locked_until);

  if (lockedUntil && lockedUntil.getTime() > Date.now()) {
    await recordLoginAttempt(user.user_id, false, "account_locked", requestMeta?.ipAddress, payload.deviceInfo, payload.continent ?? requestMeta?.continent).catch(() => undefined);
    throw new HttpError(400, "Account is temporarily locked");
  }

  // Accounts without a password (e.g. Google-only) fail like a wrong password.
  const passwordMatches = await verifyPassword(payload.password, user.password_hash);

  if (!passwordMatches) {
    await handleFailedLogin(user, "invalid_password", requestMeta?.ipAddress, payload.deviceInfo, payload.continent ?? requestMeta?.continent);
    throw new HttpError(400, "Invalid credentials");
  }

  const supabase = createServerSupabaseClient();
  const { error: updateError } = await supabase
    .from("users")
    .update({
      account_locked_until: null,
      failed_login_attempts: 0,
      last_login: new Date().toISOString(),
    })
    .eq("user_id", user.user_id);

  if (updateError) {
    throw updateError;
  }

  await recordLoginAttempt(user.user_id, true, null, requestMeta?.ipAddress, payload.deviceInfo, payload.continent ?? requestMeta?.continent).catch(() => undefined);

  return {
    ...user,
    account_locked_until: null,
    failed_login_attempts: 0,
    last_login: new Date().toISOString(),
  };
}

function codesEqual(a: string, b: string) {
  // Hashing gives equal-length buffers, so the comparison time does not depend on the guess.
  return timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
}

async function getPhoneCodeAttempts(userId: string) {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase.from("users").select("phone_verification_attempts").eq("user_id", userId).maybeSingle();

  if (error) {
    throw error;
  }

  return data ? ((data.phone_verification_attempts as number | null) ?? 0) : 0;
}

async function expirePhoneCode(tokenId: string) {
  const supabase = createServerSupabaseClient();
  const { error } = await supabase.from("phone_verification_tokens").update({ is_used: true }).eq("token_id", tokenId);

  if (error) {
    throw error;
  }
}

/**
 * Counts one guess on the user's phone code before it is compared (compare-and-swap on the
 * previous value), so parallel guesses never get more than MAX_PHONE_CODE_ATTEMPTS in total.
 * Returns the new count, or null when no guesses are left.
 */
async function reservePhoneCodeAttempt(userId: string): Promise<number | null> {
  const supabase = createServerSupabaseClient();

  // Each lost compare-and-swap means another guess was counted, so this loop is bounded.
  for (let tries = 0; tries <= MAX_PHONE_CODE_ATTEMPTS; tries += 1) {
    const { data: user, error } = await supabase.from("users").select("phone_verification_attempts").eq("user_id", userId).maybeSingle();

    if (error) {
      throw error;
    }

    if (!user) {
      return null;
    }

    const current = user.phone_verification_attempts as number | null;
    const next = (current ?? 0) + 1;

    if (next > MAX_PHONE_CODE_ATTEMPTS) {
      return null;
    }

    const update = supabase.from("users").update({ phone_verification_attempts: next }).eq("user_id", userId);
    const { data: updated, error: updateError } = await (current === null ? update.is("phone_verification_attempts", null) : update.eq("phone_verification_attempts", current)).select("user_id");

    if (updateError) {
      throw updateError;
    }

    if (updated && updated.length > 0) {
      return next;
    }
  }

  return null;
}

export async function verifyPhoneCode(payload: VerifyPhonePayload) {
  if (!payload || typeof payload.userId !== "string" || !payload.userId || typeof payload.otpCode !== "string" || !payload.otpCode.trim()) {
    throw new HttpError(400, "userId and otpCode are required");
  }

  const supabase = createServerSupabaseClient();
  const { data: token, error: tokenError } = await supabase
    .from("phone_verification_tokens")
    .select("*")
    .eq("user_id", payload.userId)
    .eq("is_used", false)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (tokenError) {
    throw tokenError;
  }

  if (!token) {
    // A code killed by too many wrong guesses leaves the counter at the maximum until a new code is issued.
    if ((await getPhoneCodeAttempts(payload.userId)) >= MAX_PHONE_CODE_ATTEMPTS) {
      throw new HttpError(400, TOO_MANY_PHONE_CODE_ATTEMPTS);
    }

    throw new HttpError(400, "No active verification code found");
  }

  const expiresAt = parseDbTimestamp(token.expires_at);

  if (!expiresAt || expiresAt.getTime() < Date.now()) {
    throw new HttpError(400, "Verification code has expired");
  }

  const attempts = await reservePhoneCodeAttempt(payload.userId);

  if (attempts === null) {
    await expirePhoneCode(token.token_id);
    throw new HttpError(400, TOO_MANY_PHONE_CODE_ATTEMPTS);
  }

  if (!codesEqual(token.otp_code, payload.otpCode.trim())) {
    if (attempts >= MAX_PHONE_CODE_ATTEMPTS) {
      await expirePhoneCode(token.token_id);
    }

    throw new HttpError(400, "Invalid verification code");
  }

  const verifiedAt = new Date().toISOString();

  const [{ error: updateTokenError }, { data: user, error: userError }] = await Promise.all([
    supabase.from("phone_verification_tokens").update({ is_used: true }).eq("token_id", token.token_id),
    supabase
      .from("users")
      .update({
        phone_verification_attempts: 0,
        phone_verification_token: null,
        phone_verified: true,
        phone_verified_at: verifiedAt,
      })
      .eq("user_id", payload.userId)
      .select("*")
      .single(),
  ]);

  if (updateTokenError) {
    throw updateTokenError;
  }

  if (userError) {
    throw userError;
  }

  return {
    message: "Phone number verified successfully",
    user: sanitizeUser(user),
  };
}

/** Issues a new phone verification code for a signed-in user, at most once per cooldown. */
export async function resendPhoneCode(user: DatabaseUserRecord): Promise<{ message: string; phoneVerification: { delivered: boolean; expiresAt: string; otpCode?: string } }> {
  if (!user.phone_number) {
    throw new HttpError(400, "No phone number on this account");
  }

  if (user.phone_verified) {
    throw new HttpError(400, "Phone number is already verified");
  }

  const supabase = createServerSupabaseClient();
  const { data: latest, error: latestError } = await supabase
    .from("phone_verification_tokens")
    .select("created_at")
    .eq("user_id", user.user_id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (latestError) {
    throw latestError;
  }

  const latestCreatedAt = parseDbTimestamp(latest?.created_at);

  if (latestCreatedAt) {
    const remainingMs = latestCreatedAt.getTime() + OTP_RESEND_COOLDOWN_SECONDS * 1000 - Date.now();

    if (remainingMs > 0) {
      throw new HttpError(429, "Please wait before requesting another code", { "Retry-After": String(Math.ceil(remainingMs / 1000)) });
    }
  }

  const { error: expireError } = await supabase.from("phone_verification_tokens").update({ is_used: true }).eq("user_id", user.user_id).eq("is_used", false);

  if (expireError) {
    throw expireError;
  }

  const otpCode = generateOtpCode();
  // Reset the attempt counter before the new code exists, so no guess can count against it early.
  const { error: userError } = await supabase.from("users").update({ phone_verification_attempts: 0, phone_verification_token: otpCode }).eq("user_id", user.user_id);

  if (userError) {
    throw userError;
  }

  const expiresAt = await storePhoneCode(user.user_id, otpCode);
  const delivered = await sendPhoneCode(user.phone_number, otpCode);

  return {
    message: delivered ? "Verification code sent" : "Verification code created, but SMS delivery is not available yet",
    phoneVerification: {
      delivered,
      expiresAt,
      otpCode: shouldExposeDevCodes() ? otpCode : undefined,
    },
  };
}

export function getRequestMeta(req: NextApiRequest) {
  const { ipAddress, userAgent } = getSessionMeta(req);

  return {
    deviceInfo: userAgent ? ({ userAgent } as Json) : undefined,
    ipAddress,
  };
}