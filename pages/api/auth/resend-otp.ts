import type { NextApiRequest, NextApiResponse } from "next";

import { resendPhoneCode } from "@/lib/auth";
import { assertSameOrigin } from "@/lib/csrf";
import { sendError } from "@/lib/errors";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { resolveSession } from "@/lib/session";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    assertSameOrigin(req);

    const session = await resolveSession(req, res);

    if (!session) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    await enforceRateLimit(req, [{ ...RATE_LIMITS.resendOtp, subject: session.record.user_id }]);

    const result = await resendPhoneCode(session.record);

    return res.status(200).json(result);
  } catch (error) {
    return sendError(res, error, "Failed to send a new verification code");
  }
}