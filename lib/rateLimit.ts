import { createHmac } from "node:crypto";
import type { IncomingMessage } from "node:http";

import { getEnv } from "@/lib/env";
import { HttpError } from "@/lib/errors";
import { createServerSupabaseClient } from "@/lib/supabase";

export interface RateLimitRule {
  /** Bucket key prefix, e.g. "login:ip". */
  name: string;
  limit: number;
  windowSeconds: number;
  /**
   * What the bucket counts. Omitted: the client IP. A string: that value (an identifier,
   * a user id). Null or empty: the rule is skipped (e.g. the field was not sent).
   */
  subject?: string | null;
}

const MINUTE = 60;
const HOUR = 60 * MINUTE;

export const RATE_LIMITS = {
  forgotPassword: { limit: 5, name: "forgot-password:ip", windowSeconds: 15 * MINUTE },
  google: { limit: 20, name: "google:ip", windowSeconds: 5 * MINUTE },
  loginIdentifier: { limit: 10, name: "login:identifier", windowSeconds: 5 * MINUTE },
  loginIp: { limit: 20, name: "login:ip", windowSeconds: 5 * MINUTE },
  recoverAccount: { limit: 5, name: "recover-account:ip", windowSeconds: 15 * MINUTE },
  refreshToken: { limit: 120, name: "refresh-token:ip", windowSeconds: 5 * MINUTE },
  register: { limit: 10, name: "register:ip", windowSeconds: HOUR },
  resendOtp: { limit: 5, name: "resend-otp:user", windowSeconds: HOUR },
  resetPassword: { limit: 10, name: "reset-password:ip", windowSeconds: 15 * MINUTE },
  verifyPhone: { limit: 20, name: "verify-phone:ip", windowSeconds: 10 * MINUTE },
} satisfies Record<string, RateLimitRule>;

const TOO_MANY_REQUESTS = "Too many requests. Please try again later.";

function firstHeader(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * The caller's IP: `x-real-ip`, else the first `x-forwarded-for` entry, else the socket address.
 * Vercel sets `x-real-ip` and overwrites `x-forwarded-for`; elsewhere these headers can be
 * spoofed by clients and are only trustworthy behind a proxy that sets them.
 */
export function getClientIp(req: IncomingMessage): string {
  const realIp = firstHeader(req.headers["x-real-ip"])?.trim();
  const forwardedFor = firstHeader(req.headers["x-forwarded-for"])?.split(",")[0]?.trim();

  return realIp || forwardedFor || req.socket?.remoteAddress || "unknown";
}

/** Trimmed, lowercased login identifier, or null when missing. */
export function normalizeIdentifier(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim().toLowerCase() : null;
}

// Keyed hash so that bucket keys reveal no IPs, emails or phone numbers, even by brute force.
function hashSubject(subject: string) {
  return createHmac("sha256", getEnv().JWT_SECRET).update(`rate-limit:${subject}`).digest("hex").slice(0, 32);
}

async function checkRule(key: string, rule: RateLimitRule) {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase.rpc("check_rate_limit", {
    p_key: key,
    p_limit: rule.limit,
    p_window_seconds: rule.windowSeconds,
  });

  if (error) {
    throw error;
  }

  const row = (Array.isArray(data) ? data[0] : data) as { allowed?: unknown; retry_after_seconds?: unknown } | null | undefined;

  if (!row || typeof row.allowed !== "boolean") {
    throw new Error("check_rate_limit returned an unexpected result");
  }

  return { allowed: row.allowed, retryAfterSeconds: Number(row.retry_after_seconds) || 1 };
}

/**
 * Records one hit per rule, in order, and throws a 429 HttpError with `Retry-After` for the
 * first rule over its limit (later rules are then not counted). If the limiter itself fails,
 * the request is allowed: authentication must not depend on it.
 */
export async function enforceRateLimit(req: IncomingMessage, rules: readonly RateLimitRule[]): Promise<void> {
  for (const rule of rules) {
    const subject = rule.subject === undefined ? getClientIp(req) : rule.subject;

    if (!subject) {
      continue;
    }

    let result: { allowed: boolean; retryAfterSeconds: number };

    try {
      result = await checkRule(`${rule.name}:${hashSubject(subject)}`, rule);
    } catch (error) {
      const message = typeof error === "object" && error !== null && "message" in error ? String(error.message) : String(error);

      console.error(`[rateLimit] check failed for ${rule.name}; allowing the request: ${message}`);
      return;
    }

    if (!result.allowed) {
      throw new HttpError(429, TOO_MANY_REQUESTS, { "Retry-After": String(Math.max(1, Math.ceil(result.retryAfterSeconds))) });
    }
  }
}
