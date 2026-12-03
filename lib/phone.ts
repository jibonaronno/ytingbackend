import { getCountryCallingCode, isSupportedCountry, parsePhoneNumberFromString } from "libphonenumber-js/max";
import type { CountryCode, PhoneNumber } from "libphonenumber-js/max";

// Server only: the full libphonenumber metadata is too large for client bundles.

export interface ParsedPhone {
  /** E.164, e.g. "+8801712345678". */
  e164: string;
  /** e.g. "+880". */
  callingCode: string;
  countryIso: string | null;
  nationalNumber: string;
}

export interface PhoneHints {
  /** ISO 3166-1 alpha-2 country for numbers typed in national format. */
  countryIso?: string | null;
  /** "+880" or "880"; used when countryIso is missing or unknown. */
  callingCode?: string | null;
}

const PHONE_CHARACTERS = /^\+?[0-9\s\-.()]+$/;

function toCountryCode(countryIso: string | null | undefined): CountryCode | undefined {
  const code = countryIso?.trim().toUpperCase();

  return code && isSupportedCountry(code) ? code : undefined;
}

function compactPhone(value: string) {
  return value.replace(/[\s\-.()]/g, "");
}

function parseWith(input: string, options: Parameters<typeof parsePhoneNumberFromString>[1]): PhoneNumber | undefined {
  try {
    return parsePhoneNumberFromString(input, options);
  } catch {
    // Unknown calling code hints throw instead of returning undefined.
    return undefined;
  }
}

export function looksLikePhone(value: string) {
  const trimmed = value.trim();

  // The character class also rules out emails.
  return PHONE_CHARACTERS.test(trimmed) && trimmed.replace(/\D/g, "").length >= 6;
}

export function parsePhone(input: string, hints?: PhoneHints): ParsedPhone | null {
  const trimmed = typeof input === "string" ? input.trim() : "";

  if (!trimmed || !PHONE_CHARACTERS.test(trimmed)) {
    return null;
  }

  let compact = compactPhone(trimmed);

  if (compact.startsWith("00")) {
    compact = `+${compact.slice(2)}`;
  }

  const country = toCountryCode(hints?.countryIso);
  let phone: PhoneNumber | undefined;

  if (compact.startsWith("+")) {
    phone = parseWith(compact, undefined);
  } else if (country) {
    phone = parseWith(compact, { defaultCountry: country });
  } else {
    const callingCode = hints?.callingCode?.trim().replace(/^\+/, "");

    if (callingCode && /^[0-9]{1,3}$/.test(callingCode)) {
      phone = parseWith(compact, { defaultCallingCode: callingCode });
    }
  }

  if (!phone || !phone.isPossible()) {
    return null;
  }

  const callingCode = phone.countryCallingCode;
  let countryIso: string | null = phone.country ?? null;

  // Possible-but-unassigned numbers have no detected country; trust a matching hint.
  if (!countryIso && country && getCountryCallingCode(country) === callingCode) {
    countryIso = country;
  }

  return {
    callingCode: `+${callingCode}`,
    countryIso,
    e164: phone.number,
    nationalNumber: phone.nationalNumber,
  };
}

/** Values to match against users.phone_number (E.164 plus legacy raw forms). */
export function phoneLookupCandidates(input: string, hints?: PhoneHints): string[] {
  const trimmed = input.trim();
  const candidates = [parsePhone(trimmed, hints)?.e164, trimmed, compactPhone(trimmed)];

  return [...new Set(candidates.filter((candidate): candidate is string => Boolean(candidate)))];
}
