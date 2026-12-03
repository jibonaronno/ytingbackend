import type { NextApiRequest, NextApiResponse } from "next";

import { verifyPhoneCode } from "@/lib/auth";
import { assertSameOrigin } from "@/lib/csrf";
import { sendError } from "@/lib/errors";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { resolveSession } from "@/lib/session";
import type { VerifyPhonePayload } from "@/lib/types";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    assertSameOrigin(req);
    await enforceRateLimit(req, [RATE_LIMITS.verifyPhone]);

    const body = (typeof req.body === "object" && req.body !== null ? req.body : {}) as Partial<VerifyPhonePayload>;
    const session = await resolveSession(req, res);
    // body.userId is only honoured without a session, for older mobile clients.
    const result = await verifyPhoneCode({
      otpCode: body.otpCode as string,
      userId: session ? session.user.user_id : body.userId,
    });

    return res.status(200).json(result);
  } catch (error) {
    return sendError(res, error, "Phone verification failed");
  }
}