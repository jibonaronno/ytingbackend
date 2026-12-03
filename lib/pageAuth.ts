import type { GetServerSideProps, GetServerSidePropsContext, GetServerSidePropsResult } from "next";

import { safeNextPath } from "@/lib/nextPath";
import { resolveSession } from "@/lib/session";
import type { PublicUser } from "@/lib/types";

type ExtraProps = Record<string, unknown>;

export type GetExtraProps<E extends ExtraProps> = (context: GetServerSidePropsContext) => E | Promise<E>;

export type SessionPageProps<E extends ExtraProps = ExtraProps> = E & { user: PublicUser };

function redirect(destination: string): { redirect: { destination: string; permanent: false } } {
  return { redirect: { destination, permanent: false } };
}

export function loginRedirectPath(resolvedUrl: string) {
  const next = safeNextPath(resolvedUrl);

  return next ? `/login?next=${encodeURIComponent(next)}` : "/login";
}

// getServerSideProps props must be JSON-serializable; `undefined` is not.
function serializable<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_key, item) => (item === undefined ? null : item))) as T;
}

async function extraProps<E extends ExtraProps>(context: GetServerSidePropsContext, getProps?: GetExtraProps<E>): Promise<E> {
  return getProps ? await getProps(context) : ({} as E);
}

/** Signed-out visitors are sent to `/login?next=...`; otherwise props are `{ user, ...extra }`. */
export function requireSession<E extends ExtraProps = ExtraProps>(getProps?: GetExtraProps<E>): GetServerSideProps<SessionPageProps<E>> {
  return async (context): Promise<GetServerSidePropsResult<SessionPageProps<E>>> => {
    const session = await resolveSession(context.req, context.res);

    if (!session) {
      return redirect(loginRedirectPath(context.resolvedUrl));
    }

    const extra = await extraProps(context, getProps);

    return { props: serializable({ ...extra, user: session.user }) };
  };
}

/** Like `requireSession`, and signed-in non-admins are sent to `/home`. */
export function requireAdmin<E extends ExtraProps = ExtraProps>(getProps?: GetExtraProps<E>): GetServerSideProps<SessionPageProps<E>> {
  return async (context): Promise<GetServerSidePropsResult<SessionPageProps<E>>> => {
    const session = await resolveSession(context.req, context.res);

    if (!session) {
      return redirect(loginRedirectPath(context.resolvedUrl));
    }

    if (!session.user.is_admin) {
      return redirect("/home");
    }

    const extra = await extraProps(context, getProps);

    return { props: serializable({ ...extra, user: session.user }) };
  };
}

/**
 * For signed-out pages (login, signup, recovery): signed-in visitors go to a safe `?next=` or `/home`.
 * Session lookup failures are logged and the page renders as signed-out so it stays reachable.
 */
export function redirectIfSignedIn<E extends ExtraProps = ExtraProps>(getProps?: GetExtraProps<E>): GetServerSideProps<E> {
  return async (context): Promise<GetServerSidePropsResult<E>> => {
    let signedIn = false;

    try {
      signedIn = (await resolveSession(context.req, context.res)) !== null;
    } catch (error) {
      console.error("redirectIfSignedIn: session lookup failed", error);
    }

    if (signedIn) {
      return redirect(safeNextPath(context.query.next) ?? "/home");
    }

    const extra = await extraProps(context, getProps);

    return { props: serializable(extra) };
  };
}
