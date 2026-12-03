import type { NextApiRequest, NextApiResponse } from "next";

import { sendError } from "@/lib/errors";
import { resolveSession } from "@/lib/session";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const session = await resolveSession(req, res);

    if (!session) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    return res.status(200).json({ user: session.user });
  } catch (error) {
    return sendError(res, error, "Failed to load session");
  }
}