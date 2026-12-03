import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { ACCESS_COOKIE } from "@/lib/cookies";
import { getBearerToken, verifyAccessToken } from "@/lib/jwt";

export async function middleware(request: NextRequest) {
  const token = getBearerToken(request.headers.get("authorization")) ?? request.cookies.get(ACCESS_COOKIE)?.value;

  if (!token) {
    return NextResponse.json({ error: "Missing bearer token" }, { status: 401 });
  }

  try {
    const verifiedToken = await verifyAccessToken(token);
    const requestHeaders = new Headers(request.headers);

    // Drop any client-supplied identity headers; only the verified token may set them.
    for (const name of [...requestHeaders.keys()]) {
      if (name.toLowerCase().startsWith("x-user-")) {
        requestHeaders.delete(name);
      }
    }

    requestHeaders.set("x-user-admin", String(verifiedToken.isAdmin));
    requestHeaders.set("x-user-email", verifiedToken.email);
    requestHeaders.set("x-user-id", verifiedToken.sub);
    requestHeaders.set("x-user-name", verifiedToken.username);

    return NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    });
  } catch {
    return NextResponse.json({ error: "Invalid or expired token" }, { status: 401 });
  }
}

export const config = {
  matcher: ["/api/users/:path*"],
};