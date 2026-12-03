import type { NextApiRequest, NextApiResponse } from "next";

import { authorizeAdminRequest } from "@/lib/admin";
import { createServerSupabaseClient } from "@/lib/supabase";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!(await authorizeAdminRequest(req, res))) {
    return;
  }

  const startedAt = Date.now();

  try {
    const supabase = createServerSupabaseClient();
    const { count, error } = await supabase.from("users").select("user_id", { count: "exact", head: true });

    if (error) {
      throw error;
    }

    return res.status(200).json({
      latencyMs: Date.now() - startedAt,
      status: "ok",
      userCount: count ?? 0,
    });
  } catch (error) {
    console.error("admin db-check failed", error);

    return res.status(500).json({ error: "Database connection failed", latencyMs: Date.now() - startedAt, status: "error" });
  }
}
