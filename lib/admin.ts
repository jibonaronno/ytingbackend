import { timingSafeEqual } from "node:crypto";
import type { NextApiRequest, NextApiResponse } from "next";

function safeEqual(a: string, b: string) {
  const bufferA = Buffer.from(a);
  const bufferB = Buffer.from(b);

  return bufferA.length === bufferB.length && timingSafeEqual(bufferA, bufferB);
}

// Supabase errors may be plain objects rather than Error instances.
export function getErrorMessage(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    return error.message;
  }

  return fallback;
}

/**
 * Checks the `x-admin-key` header against ADMIN_DASHBOARD_KEY.
 * Sends an error response and returns false when access is denied.
 */
export function requireAdminKey(req: NextApiRequest, res: NextApiResponse) {
  const expectedKey = process.env.ADMIN_DASHBOARD_KEY;

  if (!expectedKey) {
    res.status(503).json({ error: "Admin dashboard is disabled (ADMIN_DASHBOARD_KEY is not set)" });
    return false;
  }

  const header = req.headers["x-admin-key"];
  const providedKey = Array.isArray(header) ? header[0] : header;

  if (!providedKey || !safeEqual(providedKey, expectedKey)) {
    res.status(401).json({ error: "Invalid admin key" });
    return false;
  }

  return true;
}
