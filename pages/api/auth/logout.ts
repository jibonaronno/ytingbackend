import type { NextApiRequest, NextApiResponse } from "next";

import { ACCESS_COOKIE, clearSessionCookies, readCookie, REFRESH_COOKIE } from "@/lib/cookies";
import { assertSameOrigin } from "@/lib/csrf";
import { sendError } from "@/lib/errors";
import { getBearerToken, verifyAccessToken } from "@/lib/jwt";
import { revokeAllUserSessions, revokeSession, revokeSessionByRefreshToken } from "@/lib/session";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    assertSameOrigin(req);
  } catch (error) {
    return sendError(res, error, "Logout failed");
  }

  const body = typeof req.body === "object" && req.body !== null ? (req.body as Record<string, unknown>) : {};
  const bodyToken = typeof body.refreshToken === "string" && body.refreshToken ? body.refreshToken : null;
  const refreshToken = bodyToken ?? readCookie(req, REFRESH_COOKIE);

  clearSessionCookies(res);

  try {
    let caller = refreshToken ? await revokeSessionByRefreshToken(refreshToken) : null;

    if (!caller) {
      const accessToken = getBearerToken(req.headers.authorization) ?? readCookie(req, ACCESS_COOKIE);
      const payload = accessToken ? await verifyAccessToken(accessToken).catch(() => null) : null;

      if (payload) {
        const wasLive = await revokeSession(payload.sid, payload.sub);
        caller = { sessionId: payload.sid, userId: payload.sub, wasLive };
      }
    }

    // Only a session that was still live may sign the user out everywhere.
    if (caller?.wasLive && body.allDevices === true) {
      await revokeAllUserSessions(caller.userId);
    }

    return res.status(200).json({ message: "Logged out" });
  } catch (error) {
    return sendError(res, error, "Logout failed");
  }
}