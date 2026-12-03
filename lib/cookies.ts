import type { IncomingMessage, ServerResponse } from "node:http";

import { getTokenExpiry } from "@/lib/jwt";

export const ACCESS_COOKIE = "yt_access";
export const REFRESH_COOKIE = "yt_refresh";

/** API route requests and getServerSideProps requests both carry a parsed `cookies` object. */
export type CookieRequest = IncomingMessage & { cookies?: Partial<Record<string, string>> };

function baseAttributes() {
  const attributes = ["HttpOnly", "SameSite=Lax", "Path=/"];

  if (process.env.NODE_ENV === "production") {
    attributes.push("Secure");
  }

  return attributes;
}

function serializeCookie(name: string, value: string, maxAgeSeconds?: number) {
  const parts = [`${name}=${encodeURIComponent(value)}`, ...baseAttributes()];

  if (maxAgeSeconds !== undefined) {
    parts.push(`Max-Age=${maxAgeSeconds}`);

    if (maxAgeSeconds === 0) {
      parts.push("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
    }
  }

  return parts.join("; ");
}

function secondsUntilExpiry(token: string) {
  return Math.max(0, getTokenExpiry(token) - Math.floor(Date.now() / 1000));
}

// Keeps unrelated Set-Cookie values; a cookie set twice keeps only the latest value.
function appendSetCookie(res: ServerResponse, cookies: string[]) {
  const names = new Set(cookies.map((cookie) => cookie.slice(0, cookie.indexOf("="))));
  const current = res.getHeader("Set-Cookie");
  const existing = current === undefined ? [] : Array.isArray(current) ? current : [String(current)];
  const kept = existing.filter((cookie) => !names.has(cookie.slice(0, cookie.indexOf("="))));

  res.setHeader("Set-Cookie", [...kept, ...cookies]);
}

export function setSessionCookies(res: ServerResponse, tokens: { accessToken: string; refreshToken: string }, options: { remember: boolean }) {
  appendSetCookie(res, [
    serializeCookie(ACCESS_COOKIE, tokens.accessToken, options.remember ? secondsUntilExpiry(tokens.accessToken) : undefined),
    serializeCookie(REFRESH_COOKIE, tokens.refreshToken, options.remember ? secondsUntilExpiry(tokens.refreshToken) : undefined),
  ]);
}

export function clearSessionCookies(res: ServerResponse) {
  appendSetCookie(res, [serializeCookie(ACCESS_COOKIE, "", 0), serializeCookie(REFRESH_COOKIE, "", 0)]);
}

function safeDecode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function readCookie(req: CookieRequest, name: string): string | null {
  const parsed = req.cookies?.[name];

  if (typeof parsed === "string") {
    return parsed || null;
  }

  const header = req.headers?.cookie;

  if (!header) {
    return null;
  }

  for (const part of header.split(";")) {
    const separator = part.indexOf("=");

    if (separator !== -1 && part.slice(0, separator).trim() === name) {
      return safeDecode(part.slice(separator + 1).trim()) || null;
    }
  }

  return null;
}