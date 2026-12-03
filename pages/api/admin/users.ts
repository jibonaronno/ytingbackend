import type { NextApiRequest, NextApiResponse } from "next";

import { getErrorMessage, requireAdminKey } from "@/lib/admin";
import { createServerSupabaseClient } from "@/lib/supabase";

const PAGE_SIZE = 10;
const USER_COLUMNS =
  "user_id, username, email, phone_number, country, account_status, phone_verified, is_admin, created_at, last_login";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!requireAdminKey(req, res)) {
    return;
  }

  const pageParam = Array.isArray(req.query.page) ? req.query.page[0] : req.query.page;
  const page = Math.max(1, Number.parseInt(pageParam ?? "1", 10) || 1);
  const from = (page - 1) * PAGE_SIZE;

  try {
    const supabase = createServerSupabaseClient();
    const { count, data, error } = await supabase
      .from("users")
      .select(USER_COLUMNS, { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);

    if (error) {
      throw error;
    }

    const total = count ?? 0;

    return res.status(200).json({
      page,
      pageSize: PAGE_SIZE,
      total,
      totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
      users: data ?? [],
    });
  } catch (error) {
    const message = getErrorMessage(error, "Failed to load users");

    return res.status(500).json({ error: message });
  }
}
