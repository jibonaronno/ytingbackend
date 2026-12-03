import type { GetServerSideProps } from "next";

import { resolveSession } from "@/lib/session";

export const getServerSideProps: GetServerSideProps = async ({ req, res }) => {
  let signedIn = false;

  try {
    signedIn = (await resolveSession(req, res)) !== null;
  } catch (error) {
    console.error("index: session lookup failed", error);
  }

  return { redirect: { destination: signedIn ? "/home" : "/login", permanent: false } };
};

export default function IndexPage() {
  return null;
}
