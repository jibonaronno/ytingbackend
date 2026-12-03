import Head from "next/head";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import Alert from "@/components/Alert";
import Button from "@/components/Button";
import { ApiError, apiFetch, describeError } from "@/lib/client/api";
import { useAuth } from "@/lib/client/AuthContext";
import { requireAdmin } from "@/lib/pageAuth";
import { parseDbTimestamp } from "@/lib/time";
import type { PublicUser } from "@/lib/types";
import styles from "@/styles/Admin.module.css";

export const getServerSideProps = requireAdmin();

const LOGIN_AGAIN_HREF = "/login?next=%2Fadmin";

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

type DbStatus = { kind: "checking" } | { kind: "ok"; text: string } | { kind: "error"; text: string };

type AccessProblem = "expired" | "forbidden";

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

function formatCell(key: keyof AdminUserRow, value: AdminUserRow[keyof AdminUserRow]) {
  if (value === null || value === undefined) {
    return "—";
  }

  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }

  if (key === "created_at" || key === "last_login") {
    return parseDbTimestamp(value)?.toLocaleString() ?? String(value);
  }

  return String(value);
}

function accessProblemOf(error: unknown): AccessProblem | null {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return "expired";
    }

    if (error.status === 403) {
      return "forbidden";
    }
  }

  return null;
}

function displayName(user: PublicUser) {
  const fullName = [user.first_name, user.last_name].map((part) => part?.trim()).filter(Boolean).join(" ");

  return fullName || user.email;
}

export default function AdminPage({ user: initialUser }: { user: PublicUser }) {
  const { user: contextUser, logout } = useAuth();
  const user = contextUser ?? initialUser;
  const [loggingOut, setLoggingOut] = useState(false);
  const [accessProblem, setAccessProblem] = useState<AccessProblem | null>(null);
  const [dbStatus, setDbStatus] = useState<DbStatus>({ kind: "checking" });
  const [usersData, setUsersData] = useState<UsersResponse | null>(null);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const mountedRef = useRef(false);
  const initialLoadStartedRef = useRef(false);
  const dbRequestRef = useRef(0);
  const usersRequestRef = useRef(0);

  // State is only set after the request settles, and only for the latest request while mounted.
  const fetchDbStatus = useCallback(async () => {
    const requestId = ++dbRequestRef.current;
    let next: DbStatus;
    let problem: AccessProblem | null = null;

    try {
      const result = await apiFetch<{ latencyMs: number; userCount: number }>("/api/admin/db-check");
      next = { kind: "ok", text: `Connected (${result.latencyMs} ms, ${result.userCount} users)` };
    } catch (error) {
      problem = accessProblemOf(error);
      next = { kind: "error", text: describeError(error) };
    }

    if (!mountedRef.current || requestId !== dbRequestRef.current) {
      return;
    }

    setDbStatus(next);
    setAccessProblem((current) => problem ?? (next.kind === "ok" ? null : current));
  }, []);

  const fetchUsers = useCallback(async (page: number) => {
    const requestId = ++usersRequestRef.current;
    let data: UsersResponse | null = null;
    let errorText: string | null = null;
    let problem: AccessProblem | null = null;

    try {
      data = await apiFetch<UsersResponse>(`/api/admin/users?page=${page}`);
    } catch (error) {
      problem = accessProblemOf(error);
      errorText = describeError(error);
    }

    if (!mountedRef.current || requestId !== usersRequestRef.current) {
      return;
    }

    if (data || problem) {
      setUsersData(data);
    }

    setUsersError(errorText);
    setLoadingUsers(false);
    setAccessProblem((current) => problem ?? (data ? null : current));
  }, []);

  useEffect(() => {
    mountedRef.current = true;

    // Refs survive the strict-mode remount, so the initial load runs once.
    if (!initialLoadStartedRef.current) {
      initialLoadStartedRef.current = true;
      void fetchDbStatus();
      void fetchUsers(1);
    }

    return () => {
      mountedRef.current = false;
    };
  }, [fetchDbStatus, fetchUsers]);

  function checkDatabase() {
    setDbStatus({ kind: "checking" });
    void fetchDbStatus();
  }

  function loadUsers(page: number) {
    setLoadingUsers(true);
    setUsersError(null);
    void fetchUsers(page);
  }

  async function handleLogout() {
    setLoggingOut(true);
    await logout();
  }

  const dbStatusClass = dbStatus.kind === "ok" ? styles.statusOk : dbStatus.kind === "error" ? styles.statusError : styles.muted;
  const dbStatusText = dbStatus.kind === "checking" ? "Checking..." : dbStatus.text;
  const page = usersData?.page ?? 1;
  const totalPages = usersData?.totalPages ?? 1;

  return (
    <>
      <Head>
        <title>Admin dashboard · Yting</title>
      </Head>
      <main className={styles.page}>
        <header className={styles.header}>
          <h1 className={styles.brand}>Admin dashboard</h1>
          <div className={styles.account}>
            <p className={styles.signedInAs}>
              Signed in as <strong>{displayName(user)}</strong>
            </p>
            <Link href="/home">Back to home</Link>
            <Button loading={loggingOut} onClick={handleLogout} type="button" variant="secondary">
              Log out
            </Button>
          </div>
        </header>

        {accessProblem ? (
          <div className={styles.notice}>
            <Alert kind="error">
              {accessProblem === "expired" ? (
                <>
                  <p>Your session has expired. Sign in again to keep using the admin dashboard.</p>
                  <p>
                    <Link href={LOGIN_AGAIN_HREF}>Sign in again</Link>
                  </p>
                </>
              ) : (
                <>
                  <p>Your account no longer has admin access. Sign in with an admin account to continue.</p>
                  <p>
                    <Button disabled={loggingOut} onClick={handleLogout} type="button" variant="link">
                      Log out and sign in again
                    </Button>
                  </p>
                </>
              )}
            </Alert>
          </div>
        ) : null}

        <section aria-labelledby="db-title" className={styles.card}>
          <h2 className={styles.cardTitle} id="db-title">
            Database
          </h2>
          <div className={styles.toolbar}>
            <Button disabled={dbStatus.kind === "checking"} onClick={checkDatabase} type="button" variant="secondary">
              Check DB connection
            </Button>
            <span aria-live="polite" className={`${styles.status} ${dbStatusClass}`}>
              {dbStatusText}
            </span>
          </div>
        </section>

        <section aria-labelledby="users-title" className={styles.card}>
          <h2 className={styles.cardTitle} id="users-title">
            Latest users
          </h2>
          <div className={styles.toolbar}>
            <Button disabled={loadingUsers} onClick={() => loadUsers(1)} type="button" variant="secondary">
              {usersData ? "Reload" : "Load users"}
            </Button>
            <Button disabled={!usersData || loadingUsers || page <= 1} onClick={() => loadUsers(page - 1)} type="button" variant="secondary">
              Prev
            </Button>
            <Button
              disabled={!usersData || loadingUsers || page >= totalPages}
              onClick={() => loadUsers(page + 1)}
              type="button"
              variant="secondary"
            >
              Next
            </Button>
            <span aria-live="polite" className={styles.muted}>
              {loadingUsers
                ? "Loading..."
                : usersData
                  ? `Page ${page} of ${totalPages} (${usersData.total} users)`
                  : null}
            </span>
          </div>
          {usersError && !accessProblem ? (
            <div className={styles.notice}>
              <Alert kind="error">{usersError}</Alert>
            </div>
          ) : null}
          {usersData && !accessProblem ? (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    {columns.map((column) => (
                      <th key={column.key} scope="col">
                        {column.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {usersData.users.length === 0 ? (
                    <tr>
                      <td colSpan={columns.length}>No users found.</td>
                    </tr>
                  ) : (
                    usersData.users.map((row) => (
                      <tr key={row.user_id}>
                        {columns.map((column) => (
                          <td key={column.key}>{formatCell(column.key, row[column.key])}</td>
                        ))}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      </main>
    </>
  );
}
