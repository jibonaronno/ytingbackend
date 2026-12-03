import "@/styles/globals.css";

import type { AppProps } from "next/app";
import Head from "next/head";

import { AuthProvider } from "@/lib/client/AuthContext";
import type { PublicUser } from "@/lib/types";

export default function App({ Component, pageProps }: AppProps<{ user?: PublicUser | null }>) {
  return (
    <>
      <Head>
        <meta content="width=device-width, initial-scale=1" name="viewport" />
      </Head>
      <AuthProvider initialUser={pageProps.user ?? null}>
        <Component {...pageProps} />
      </AuthProvider>
    </>
  );
}
