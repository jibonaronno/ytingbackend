import type { NextApiRequest, NextApiResponse } from "next";

import { sendError } from "@/lib/errors";
import { getUserRecordById, sanitizeUser } from "@/lib/users";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const requesterIdHeader = req.headers["x-user-id"];
  const requesterAdminHeader = req.headers["x-user-admin"];
  const requesterId = Array.isArray(requesterIdHeader) ? requesterIdHeader[0] : requesterIdHeader;
  const requesterIsAdmin = (Array.isArray(requesterAdminHeader) ? requesterAdminHeader[0] : requesterAdminHeader) === "true";
  const requestedId = typeof req.query.id === "string" ? req.query.id : req.query.id?.[0];

  if (!requesterId) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  if (!requestedId) {
    return res.status(400).json({ error: "User id is required" });
  }

  if (!requesterIsAdmin && requesterId !== requestedId) {
    return res.status(403).json({ error: "Forbidden" });
  }

  // A malformed id cannot match any user; answering here avoids a database type error.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestedId)) {
    return res.status(404).json({ error: "User not found" });
  }

  try {
    const user = await getUserRecordById(requestedId);

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    return res.status(200).json({ user: sanitizeUser(user) });
  } catch (error) {
    return sendError(res, error, "Failed to load user");
  }
}
