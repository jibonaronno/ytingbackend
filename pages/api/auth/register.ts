import type { NextApiRequest, NextApiResponse } from "next";

import { registerUser } from "@/lib/auth";
import { assertSameOrigin } from "@/lib/csrf";
import { sendError } from "@/lib/errors";
import { guessCountryIso } from "@/lib/geo";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { getSessionMode, issueSession } from "@/lib/session";
import type { RegisterPayload } from "@/lib/types";

type RegisterBody = RegisterPayload & { remember?: boolean; session?: string };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    assertSameOrigin(req);
    await enforceRateLimit(req, [RATE_LIMITS.register]);

    const payload = (typeof req.body === "object" && req.body !== null ? req.body : {}) as RegisterBody;
    const hasCountryHint = [payload.countryIso, payload.phoneCountryCode].some((hint) => typeof hint === "string" && hint.trim() !== "");
    const { phoneVerification, user } = await registerUser(hasCountryHint ? payload : { ...payload, countryIso: guessCountryIso(req) ?? undefined });
    const session = await issueSession(user, req, res, {
      mode: getSessionMode(payload),
      remember: payload.remember === true,
    });

    return res.status(201).json({
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      phoneVerification,
      user: session.user,
    });
  } catch (error) {
    return sendError(res, error, "Registration failed");
  }
}