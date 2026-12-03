import { timingSafeEqual } from "node:crypto";
import type { NextApiRequest, NextApiResponse } from "next";

import { sendError } from "@/lib/errors";
import { resolveSession } from "@/lib/session";
import type { ResolvedSession } from "@/lib/session";
import { isAccountActive } from "@/lib/users";

export type AdminAccess = { via: "key" } | { via: "session"; session: ResolvedSession };

function safeEqual(a: string, b: string) {
  const bufferA = Buffer.from(a);
  const bufferB = Buffer.from(b);

  return bufferA.length === bufferB.length && timingSafeEqual(bufferA, bufferB);
}

/**
 * Allows a request with a valid `x-admin-key` header (API-only fallback, needs ADMIN_DASHBOARD_KEY)
 * or a session whose user is an active admin according to the database.
 * Otherwise sends 401/403/500 and returns null; never throws.
 */
export async function authorizeAdminRequest(req: NextApiRequest, res: NextApiResponse): Promise<AdminAccess | null> {
  const header = req.headers["x-admin-key"];

  if (header !== undefined) {
    const expectedKey = process.env.ADMIN_DASHBOARD_KEY;
    const providedKey = Array.isArray(header) ? header[0] : header;

    // A key that was sent but is wrong never falls through to the session check.
    if (expectedKey && providedKey && safeEqual(providedKey, expectedKey)) {
      return { via: "key" };
    }

    res.status(401).json({ error: "Invalid admin key" });
    return null;
  }

  try {
    const session = await resolveSession(req, res);

    if (!session || !isAccountActive(session.record)) {
      res.status(401).json({ error: "Not authenticated" });
      return null;
    }

    if (session.record.is_admin !== true) {
      res.status(403).json({ error: "Admin access required" });
      return null;
    }

    return { session, via: "session" };
  } catch (error) {
    sendError(res, error, "Could not verify admin access");
    return null;
  }
}
