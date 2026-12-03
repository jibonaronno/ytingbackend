import Head from "next/head";
import Link from "next/link";
import { useState } from "react";

import Button from "@/components/Button";
import { useAuth } from "@/lib/client/AuthContext";
import { requireSession } from "@/lib/pageAuth";
import type { PublicUser } from "@/lib/types";
import styles from "@/styles/Home.module.css";

export const getServerSideProps = requireSession();

function formatPhone(user: PublicUser) {
  if (!user.phone_number) {
    return "Not added";
  }

  return user.phone_verified ? `${user.phone_number} (verified)` : `${user.phone_number} (not verified)`;
}

export default function HomePage({ user: initialUser }: { user: PublicUser }) {
  const { user: contextUser, logout } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);
  const user = contextUser ?? initialUser;
  const name = user.first_name?.trim() || user.username;
  const needsPhoneVerification = Boolean(user.phone_number) && !user.phone_verified;

  async function handleLogout() {
    setLoggingOut(true);
    await logout();
  }

  return (
    <>
      <Head>
        <title>Home · Yting</title>
      </Head>
      <main className={styles.page}>
        <header className={styles.header}>
          <p className={styles.brand}>Yting</p>
          <Button loading={loggingOut} onClick={handleLogout} type="button" variant="secondary">
            Log out
          </Button>
        </header>

        <section aria-labelledby="home-title" className={styles.card}>
          <h1 className={styles.title} id="home-title">
            Welcome, {name}
          </h1>
          <dl className={styles.details}>
            <dt>Username</dt>
            <dd>{user.username}</dd>
            <dt>Email</dt>
            <dd>{user.email}</dd>
            <dt>Phone</dt>
            <dd>{formatPhone(user)}</dd>
            <dt>Country</dt>
            <dd>{user.country ?? "Not set"}</dd>
          </dl>

          {needsPhoneVerification || user.is_admin ? (
            <div className={styles.actions}>
              {needsPhoneVerification ? (
                <Link className={styles.actionLink} href="/verify-phone">
                  Verify phone
                </Link>
              ) : null}
              {user.is_admin ? (
                <Link className={styles.actionLink} href="/admin">
                  Admin dashboard
                </Link>
              ) : null}
            </div>
          ) : null}
        </section>
      </main>
    </>
  );
}
