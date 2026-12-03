import { useState } from "react";

const endpoints = [
  "POST /api/auth/register",
  "POST /api/auth/login",
  "POST /api/auth/verify-phone",
  "POST /api/auth/refresh-token",
  "GET /api/users/profile",
  "GET /api/users/[id]",
  "GET /api/health",
  "GET /api/admin/db-check (x-admin-key)",
  "GET /api/admin/users?page=N (x-admin-key)",
];

interface AdminUserRow {
  user_id: string;
  username: string;
  email: string;
  phone_number: string | null;
  country: string | null;
  account_status: string | null;
  phone_verified: boolean | null;
  is_admin: boolean | null;
  created_at: string | null;
  last_login: string | null;
}

interface UsersResponse {
  page: number;
  total: number;
  totalPages: number;
  users: AdminUserRow[];
}

type DbStatus = { kind: "idle" } | { kind: "checking" } | { kind: "ok"; text: string } | { kind: "error"; text: string };

const columns: { key: keyof AdminUserRow; label: string }[] = [
  { key: "user_id", label: "User ID" },
  { key: "username", label: "Username" },
  { key: "email", label: "Email" },
  { key: "phone_number", label: "Phone" },
  { key: "country", label: "Country" },
  { key: "account_status", label: "Status" },
  { key: "phone_verified", label: "Phone verified" },
  { key: "is_admin", label: "Admin" },
  { key: "created_at", label: "Created" },
  { key: "last_login", label: "Last login" },
];

const cellStyle = { border: "1px solid #ccc", padding: "6px 8px", textAlign: "left" as const, whiteSpace: "nowrap" as const };

function formatCell(key: keyof AdminUserRow, value: AdminUserRow[keyof AdminUserRow]) {
  if (value === null || value === undefined) {
    return "—";
  }

  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }

  if ((key === "created_at" || key === "last_login") && value) {
    return new Date(value).toLocaleString();
  }

  return String(value);
}

async function adminFetch<T>(url: string, adminKey: string): Promise<T> {
  const response = await fetch(url, { headers: { "x-admin-key": adminKey } });
  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(body.error ?? `Request failed (${response.status})`);
  }

  return body as T;
}

export default function HomePage() {
  const [adminKey, setAdminKey] = useState("");
  const [dbStatus, setDbStatus] = useState<DbStatus>({ kind: "idle" });
  const [usersData, setUsersData] = useState<UsersResponse | null>(null);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [loadingUsers, setLoadingUsers] = useState(false);

  async function checkDatabase() {
    setDbStatus({ kind: "checking" });

    try {
      const result = await adminFetch<{ latencyMs: number; userCount: number }>("/api/admin/db-check", adminKey);
      setDbStatus({ kind: "ok", text: `Connected (${result.latencyMs} ms, ${result.userCount} users)` });
    } catch (error) {
      setDbStatus({ kind: "error", text: error instanceof Error ? error.message : "Connection failed" });
    }
  }

  async function loadUsers(page: number) {
    setLoadingUsers(true);
    setUsersError(null);

    try {
      setUsersData(await adminFetch<UsersResponse>(`/api/admin/users?page=${page}`, adminKey));
    } catch (error) {
      setUsersError(error instanceof Error ? error.message : "Failed to load users");
    } finally {
      setLoadingUsers(false);
    }
  }

  const dbLabelColor = dbStatus.kind === "ok" ? "green" : dbStatus.kind === "error" ? "crimson" : "#555";
  const dbLabelText =
    dbStatus.kind === "idle" ? "Not checked" : dbStatus.kind === "checking" ? "Checking..." : dbStatus.text;
  const page = usersData?.page ?? 1;
  const totalPages = usersData?.totalPages ?? 1;

  return (
    <main style={{ fontFamily: "Arial, sans-serif", margin: "0 auto", maxWidth: 1200, padding: "48px 24px" }}>
      <h1>ytingbackend</h1>
      <p>Vercel-ready Next.js backend for Yting mobile APIs.</p>

      <h2>Admin dashboard</h2>
      <label>
        Admin key:{" "}
        <input
          autoComplete="off"
          onChange={(event) => setAdminKey(event.target.value)}
          placeholder="ADMIN_DASHBOARD_KEY"
          type="password"
          value={adminKey}
        />
      </label>

      <section style={{ alignItems: "center", display: "flex", gap: 12, marginTop: 16 }}>
        <button disabled={!adminKey || dbStatus.kind === "checking"} onClick={checkDatabase} type="button">
          Check DB connection
        </button>
        <span style={{ color: dbLabelColor, fontWeight: "bold" }}>Database: {dbLabelText}</span>
      </section>

      <section style={{ marginTop: 24 }}>
        <h3>Latest users</h3>
        <div style={{ alignItems: "center", display: "flex", gap: 12, marginBottom: 12 }}>
          <button disabled={!adminKey || loadingUsers} onClick={() => loadUsers(1)} type="button">
            {usersData ? "Reload" : "Load users"}
          </button>
          <button disabled={!usersData || loadingUsers || page <= 1} onClick={() => loadUsers(page - 1)} type="button">
            Prev
          </button>
          <button
            disabled={!usersData || loadingUsers || page >= totalPages}
            onClick={() => loadUsers(page + 1)}
            type="button"
          >
            Next
          </button>
          {usersData && (
            <span>
              Page {page} of {totalPages} ({usersData.total} users)
            </span>
          )}
          {loadingUsers && <span>Loading...</span>}
        </div>
        {usersError && <p style={{ color: "crimson" }}>{usersError}</p>}
        {usersData && (
          <div style={{ overflowX: "auto" }}>
            <table style={{ borderCollapse: "collapse", fontSize: 14, width: "100%" }}>
              <thead>
                <tr>
                  {columns.map((column) => (
                    <th key={column.key} style={{ ...cellStyle, background: "#f3f3f3" }}>
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {usersData.users.length === 0 ? (
                  <tr>
                    <td colSpan={columns.length} style={cellStyle}>
                      No users found.
                    </td>
                  </tr>
                ) : (
                  usersData.users.map((user) => (
                    <tr key={user.user_id}>
                      {columns.map((column) => (
                        <td key={column.key} style={cellStyle}>
                          {formatCell(column.key, user[column.key])}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <h2>Available endpoints</h2>
      <ul>
        {endpoints.map((endpoint) => (
          <li key={endpoint}>{endpoint}</li>
        ))}
      </ul>
      <p>See /instructionA.md in the repository for local setup, deployment, and API testing steps.</p>
    </main>
  );
}
