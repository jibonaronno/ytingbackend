import type { NextApiRequest, NextApiResponse } from "next";

import { assertSameOrigin } from "@/lib/csrf";
import { sendError } from "@/lib/errors";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { readBodyFields, resetPassword, resolveCountryIso } from "@/lib/recovery";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    assertSameOrigin(req);
    await enforceRateLimit(req, [RATE_LIMITS.resetPassword]);

    const body = readBodyFields(req.body, ["code", "countryIso", "identifier", "newPassword"]);
    const result = await resetPassword({
      code: body.code,
      countryIso: resolveCountryIso(body.countryIso, req),
      identifier: body.identifier,
      newPassword: body.newPassword,
    });

    return res.status(200).json(result);
  } catch (error) {
    return sendError(res, error, "Password reset failed");
  }
}