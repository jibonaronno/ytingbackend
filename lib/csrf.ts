import type { IncomingMessage } from "node:http";

import { HttpError } from "@/lib/errors";

const STATE_CHANGING_METHODS = new Set(["DELETE", "PATCH", "POST", "PUT"]);

function firstHeader(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function firstListEntry(value: string | string[] | undefined) {
  return firstHeader(value)?.split(",")[0]?.trim() || undefined;
}

/** Normalized `scheme://host[:port]` (lowercase host, default port dropped), or null when invalid. */
function parseOrigin(value: string): string | null {
  try {
    const url = new URL(value);

    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) {
      return null;
    }

    return url.origin;
  } catch {
    return null;
  }
}

/** The origin the request was sent to, from `x-forwarded-proto`/`x-forwarded-host` or `Host`. */
export function getRequestOrigin(req: IncomingMessage): string | null {
  const host = firstListEntry(req.headers["x-forwarded-host"]) ?? firstHeader(req.headers.host)?.trim();

  if (!host) {
    return null;
  }

  const encrypted = (req.socket as { encrypted?: boolean } | undefined)?.encrypted === true;
  const protocol = (firstListEntry(req.headers["x-forwarded-proto"]) ?? (encrypted ? "https" : "http")).toLowerCase();

  // Reject anything that would make the URL parser read a path or credentials out of the host.
  if (/[/\\@?#\s]/.test(host)) {
    return null;
  }

  return parseOrigin(`${protocol}://${host}`);
}

/** Extra trusted origins from the comma separated `ALLOWED_ORIGINS` env variable. */
function getAllowedOrigins(): string[] {
  return (process.env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map(parseOrigin)
    .filter((origin): origin is string => origin !== null);
}

/**
 * Blocks state-changing requests sent by another site. A request with an `Origin` header must
 * come from this origin or one in `ALLOWED_ORIGINS`; without `Origin`, `Sec-Fetch-Site: cross-site`
 * is rejected. Requests with neither header (mobile app, curl, servers) are allowed.
 */
export function assertSameOrigin(req: IncomingMessage): void {
  if (!STATE_CHANGING_METHODS.has((req.method ?? "").toUpperCase())) {
    return;
  }

  const originHeader = firstHeader(req.headers.origin)?.trim();

  if (originHeader !== undefined) {
    const origin = originHeader === "null" ? null : parseOrigin(originHeader);

    if (origin && (origin === getRequestOrigin(req) || getAllowedOrigins().includes(origin))) {
      return;
    }

    throw new HttpError(403, "Cross-site request blocked");
  }

  if (firstHeader(req.headers["sec-fetch-site"])?.trim().toLowerCase() === "cross-site") {
    throw new HttpError(403, "Cross-site request blocked");
  }
}
