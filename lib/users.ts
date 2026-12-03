import { looksLikePhone, phoneLookupCandidates } from "@/lib/phone";
import { createServerSupabaseClient } from "@/lib/supabase";
import type { DatabaseUserRecord, PublicUser } from "@/lib/types";

export function isEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function isPhone(value: string) {
  return /^\+?[0-9]{6,20}$/.test(value);
}

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function normalizeUsername(username: string) {
  return username.trim().toLowerCase();
}

export function normalizePhone(phoneNumber: string) {
  return phoneNumber.trim();
}

export function isAccountActive(user: DatabaseUserRecord) {
  return user.is_active && user.account_status === "active";
}

export function sanitizeUser(user: DatabaseUserRecord): PublicUser {
  return {
    account_status: user.account_status,
    continent: user.continent,
    country: user.country,
    created_at: user.created_at,
    date_of_birth: user.date_of_birth,
    email: user.email,
    email_verified: user.email_verified,
    first_name: user.first_name,
    gender: user.gender,
    is_active: user.is_active,
    is_admin: user.is_admin,
    last_login: user.last_login,
    last_name: user.last_name,
    metadata: user.metadata,
    phone_country_code: user.phone_country_code,
    phone_number: user.phone_number,
    phone_verified: user.phone_verified,
    phone_verified_at: user.phone_verified_at,
    preferred_language: user.preferred_language,
    profile_picture_url: user.profile_picture_url,
    timezone: user.timezone,
    updated_at: user.updated_at,
    user_id: user.user_id,
    username: user.username,
  };
}

export interface IdentifierLookupOptions {
  /** ISO 3166-1 alpha-2 hint for phone numbers typed without a country code. */
  countryIso?: string | null;
}

export async function findUserByIdentifier(identifier: string, options?: IdentifierLookupOptions): Promise<DatabaseUserRecord | null> {
  const supabase = createServerSupabaseClient();
  const trimmed = identifier.trim();

  let query = supabase.from("users").select("*").limit(1);

  if (isEmail(trimmed)) {
    query = query.eq("email", normalizeEmail(trimmed));
  } else if (looksLikePhone(trimmed)) {
    query = query.in("phone_number", phoneLookupCandidates(trimmed, { countryIso: options?.countryIso }));
  } else {
    query = query.eq("username", normalizeUsername(trimmed));
  }

  const { data, error } = await query.maybeSingle();

  if (error) {
    throw error;
  }

  return data as DatabaseUserRecord | null;
}

export async function getUserRecordById(userId: string): Promise<DatabaseUserRecord | null> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase.from("users").select("*").eq("user_id", userId).maybeSingle();

  if (error) {
    throw error;
  }

  return data as DatabaseUserRecord | null;
}