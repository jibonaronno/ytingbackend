import type { NextApiRequest, NextApiResponse } from "next";

import { authorizeAdminRequest } from "@/lib/admin";
import { createServerSupabaseClient } from "@/lib/supabase";

const PAGE_SIZE = 10;
const MAX_PAGE = 1_000_000;
// PostgREST rejects a range that starts past the last row.
const RANGE_NOT_SATISFIABLE = "PGRST103";
const USER_COLUMNS =
  "user_id, username, email, phone_number, country, account_status, phone_verified, is_admin, created_at, last_login";

function parsePage(value: string | string[] | undefined) {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim();

  if (!raw || !/^\d+$/.test(raw)) {
    return 1;
  }

  return Math.min(MAX_PAGE, Math.max(1, Number(raw)));
}

async function fetchPage(page: number) {
  const from = (page - 1) * PAGE_SIZE;
  const supabase = createServerSupabaseClient();

  return supabase
    .from("users")
    .select(USER_COLUMNS, { count: "exact" })
    .order("created_at", { ascending: false })
    .range(from, from + PAGE_SIZE - 1);
}

async function countUsers() {
  const supabase = createServerSupabaseClient();
  const { count, error } = await supabase.from("users").select("user_id", { count: "exact", head: true });

  if (error) {
    throw error;
  }

  return count ?? 0;
}

function totalPagesFor(total: number) {
  return Math.max(1, Math.ceil(total / PAGE_SIZE));
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!(await authorizeAdminRequest(req, res))) {
    return;
  }

  let page = parsePage(req.query.page);

  try {
    let result = await fetchPage(page);
    const outOfRange =
      page > 1 &&
      (result.error?.code === RANGE_NOT_SATISFIABLE || (!result.error && page > totalPagesFor(result.count ?? 0)));

    // A page past the end is served as the last page.
    if (outOfRange) {
      page = Math.min(page, totalPagesFor(await countUsers()));
      result = await fetchPage(page);
    }

    const { count, data, error } = result;

    if (error) {
      throw error;
    }

    const total = count ?? 0;

    return res.status(200).json({
      page,
      pageSize: PAGE_SIZE,
      total,
      totalPages: totalPagesFor(total),
      users: data ?? [],
    });
  } catch (error) {
    console.error("admin users query failed", error);

    return res.status(500).json({ error: "Failed to load users" });
  }
}
