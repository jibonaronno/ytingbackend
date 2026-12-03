import Head from "next/head";
import type { ReactNode } from "react";

import styles from "@/styles/AuthLayout.module.css";

export interface AuthLayoutProps {
  title: string;
  subtitle?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

export default function AuthLayout({ title, subtitle, footer, children }: AuthLayoutProps) {
  return (
    <>
      <Head>
        <title>{`${title} · Yting`}</title>
      </Head>
      <main className={styles.page}>
        <p className={styles.brand}>Yting</p>
        <section aria-labelledby="auth-title" className={styles.card}>
          <h1 className={styles.title} id="auth-title">
            {title}
          </h1>
          {subtitle ? <div className={styles.subtitle}>{subtitle}</div> : null}
          <div className={styles.body}>{children}</div>
        </section>
        {footer ? <div className={styles.footer}>{footer}</div> : null}
      </main>
    </>
  );
}
