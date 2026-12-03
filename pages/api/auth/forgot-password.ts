import type { NextApiRequest, NextApiResponse } from "next";

import { assertSameOrigin } from "@/lib/csrf";
import { sendError } from "@/lib/errors";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { readBodyFields, requestPasswordReset, resolveCountryIso } from "@/lib/recovery";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    assertSameOrigin(req);
    await enforceRateLimit(req, [RATE_LIMITS.forgotPassword]);

    const body = readBodyFields(req.body, ["countryIso", "identifier"]);
    const result = await requestPasswordReset({
      countryIso: resolveCountryIso(body.countryIso, req),
      identifier: body.identifier,
    });

    return res.status(200).json(result);
  } catch (error) {
    return sendError(res, error, "Password reset request failed");
  }
}