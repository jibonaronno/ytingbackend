import type { NextApiRequest, NextApiResponse } from "next";

import { getRequestMeta } from "@/lib/auth";
import { assertSameOrigin } from "@/lib/csrf";
import { HttpError, sendError } from "@/lib/errors";
import { isGoogleSignInConfigured, signInWithGoogleProfile, verifyGoogleIdToken } from "@/lib/google";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { getSessionMode, issueSession } from "@/lib/session";

interface GoogleSignInBody {
  credential?: unknown;
  remember?: unknown;
  session?: unknown;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    assertSameOrigin(req);

    if (!isGoogleSignInConfigured()) {
      throw new HttpError(503, "Google sign-in is not configured");
    }

    const payload = (typeof req.body === "object" && req.body !== null && !Array.isArray(req.body) ? req.body : {}) as GoogleSignInBody;

    if (typeof payload.credential !== "string" || !payload.credential.trim()) {
      throw new HttpError(400, "credential is required");
    }

    await enforceRateLimit(req, [RATE_LIMITS.google]);

    const profile = await verifyGoogleIdToken(payload.credential.trim());
    const user = await signInWithGoogleProfile(profile, getRequestMeta(req));
    const result = await issueSession(user, req, res, {
      mode: getSessionMode(payload),
      remember: payload.remember === true,
    });

    return res.status(200).json(result);
  } catch (error) {
    return sendError(res, error, "Google sign-in failed");
  }
}
