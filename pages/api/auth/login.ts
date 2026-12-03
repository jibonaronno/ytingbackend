import type { NextApiRequest, NextApiResponse } from "next";

import { authenticateUser, getRequestMeta } from "@/lib/auth";
import { assertSameOrigin } from "@/lib/csrf";
import { sendError } from "@/lib/errors";
import { guessCountryIso } from "@/lib/geo";
import { enforceRateLimit, normalizeIdentifier, RATE_LIMITS } from "@/lib/rateLimit";
import { getSessionMode, issueSession } from "@/lib/session";
import type { LoginPayload } from "@/lib/types";

type LoginBody = LoginPayload & { remember?: boolean; session?: string };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    assertSameOrigin(req);

    const payload = (typeof req.body === "object" && req.body !== null ? req.body : {}) as LoginBody;

    await enforceRateLimit(req, [RATE_LIMITS.loginIp, { ...RATE_LIMITS.loginIdentifier, subject: normalizeIdentifier(payload.identifier) }]);

    const countryIso = typeof payload.countryIso === "string" && payload.countryIso.trim() ? payload.countryIso : guessCountryIso(req) ?? undefined;
    const user = await authenticateUser({ ...payload, countryIso }, {
      ...getRequestMeta(req),
      continent: payload.continent,
    });
    const result = await issueSession(user, req, res, {
      mode: getSessionMode(payload),
      remember: payload.remember === true,
    });

    return res.status(200).json(result);
  } catch (error) {
    return sendError(res, error, "Login failed");
  }
}