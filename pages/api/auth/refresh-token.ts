import type { NextApiRequest, NextApiResponse } from "next";

import { clearSessionCookies, readCookie, REFRESH_COOKIE, setSessionCookies } from "@/lib/cookies";
import { assertSameOrigin } from "@/lib/csrf";
import { HttpError, sendError } from "@/lib/errors";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { getSessionMeta, rotateSession } from "@/lib/session";
import { sanitizeUser } from "@/lib/users";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const body = typeof req.body === "object" && req.body !== null ? (req.body as Record<string, unknown>) : {};
  const bodyToken = typeof body.refreshToken === "string" && body.refreshToken ? body.refreshToken : null;
  const cookieToken = bodyToken ? null : readCookie(req, REFRESH_COOKIE);

  // Outside the main try: a blocked or rate limited request must keep the session cookies.
  try {
    assertSameOrigin(req);
    await enforceRateLimit(req, [RATE_LIMITS.refreshToken]);
  } catch (error) {
    return sendError(res, error, "Token refresh failed");
  }

  if (!bodyToken && !cookieToken) {
    return res.status(400).json({ error: "refreshToken is required" });
  }

  try {
    if (bodyToken) {
      const rotated = await rotateSession(bodyToken, getSessionMeta(req));

      return res.status(200).json({
        accessToken: rotated.accessToken,
        refreshToken: rotated.refreshToken,
        user: sanitizeUser(rotated.user),
      });
    }

    const rotated = await rotateSession(cookieToken as string, getSessionMeta(req));

    setSessionCookies(res, rotated, { remember: rotated.remember });

    return res.status(200).json({ user: sanitizeUser(rotated.user) });
  } catch (error) {
    if (!bodyToken && error instanceof HttpError) {
      clearSessionCookies(res);
    }

    return sendError(res, error, "Token refresh failed");
  }
}