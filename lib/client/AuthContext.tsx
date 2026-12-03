import { useRouter } from "next/router";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { apiFetch } from "@/lib/client/api";
import type { PublicUser } from "@/lib/types";

export interface AuthContextValue {
  user: PublicUser | null;
  setUser(user: PublicUser | null): void;
  logout(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ initialUser, children }: { initialUser: PublicUser | null; children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<PublicUser | null>(initialUser);
  const [syncedInitialUser, setSyncedInitialUser] = useState<PublicUser | null>(initialUser);

  // Adopt a new server-provided user when navigating between pages.
  if (initialUser !== syncedInitialUser) {
    setSyncedInitialUser(initialUser);
    setUser(initialUser);
  }

  const logout = useCallback(async () => {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch (error) {
      console.error("Logout request failed", error);
    }

    setUser(null);
    await router.replace("/login");
  }, [router]);

  const value = useMemo<AuthContextValue>(() => ({ logout, setUser, user }), [logout, user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }

  return context;
}
