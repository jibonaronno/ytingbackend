import { decodeJwt, jwtVerify, SignJWT } from "jose";

import { getEnv } from "@/lib/env";
import type { AuthTokenPayload } from "@/lib/types";

const ISSUER = "ytingbackend";
const AUDIENCE = "yting-mobile-app";

export type AccessTokenClaims = Omit<AuthTokenPayload, "jti" | "type">;

export type RefreshTokenClaims = AccessTokenClaims & { jti: string };

export interface SignRefreshTokenOptions {
  // A jose duration string such as "1d", or an absolute expiry in epoch seconds.
  expiresIn?: string | number;
}

function getSecret(secret: string) {
  return new TextEncoder().encode(secret);
}

async function signToken(claims: AccessTokenClaims, type: "access" | "refresh", secret: string, expiresIn: string | number, jti?: string) {
  const token = new SignJWT({
    email: claims.email,
    isAdmin: claims.isAdmin,
    sid: claims.sid,
    type,
    username: claims.username,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime(expiresIn);

  if (jti) {
    token.setJti(jti);
  }

  return token.sign(getSecret(secret));
}

export async function signAccessToken(claims: AccessTokenClaims) {
  const env = getEnv();

  return signToken(claims, "access", env.JWT_SECRET, env.ACCESS_TOKEN_TTL);
}

export async function signRefreshToken(claims: RefreshTokenClaims, options?: SignRefreshTokenOptions) {
  if (!claims.jti) {
    throw new Error("Refresh tokens require a jti");
  }

  const env = getEnv();

  return signToken(claims, "refresh", env.JWT_REFRESH_SECRET, options?.expiresIn ?? env.REFRESH_TOKEN_TTL, claims.jti);
}

async function verifyToken(token: string, secret: string, expectedType: "access" | "refresh") {
  const verified = await jwtVerify(token, getSecret(secret), {
    algorithms: ["HS256"],
    audience: AUDIENCE,
    issuer: ISSUER,
  });

  const payload = verified.payload;

  if (payload.type !== expectedType || !payload.sub || !payload.email || !payload.username || typeof payload.sid !== "string" || !payload.sid) {
    throw new Error("Invalid token payload");
  }

  return {
    email: String(payload.email),
    isAdmin: Boolean(payload.isAdmin),
    sid: payload.sid,
    sub: String(payload.sub),
    type: expectedType,
    username: String(payload.username),
    ...(payload.jti ? { jti: String(payload.jti) } : {}),
  } satisfies AuthTokenPayload;
}

export async function verifyAccessToken(token: string): Promise<AuthTokenPayload> {
  return verifyToken(token, getEnv().JWT_SECRET, "access");
}

export async function verifyRefreshToken(token: string): Promise<AuthTokenPayload & { jti: string }> {
  const payload = await verifyToken(token, getEnv().JWT_REFRESH_SECRET, "refresh");

  if (!payload.jti) {
    throw new Error("Invalid token payload");
  }

  return { ...payload, jti: payload.jti };
}

/** Returns the `exp` claim (epoch seconds) of a token this server signed. Does not verify the signature. */
export function getTokenExpiry(token: string) {
  const { exp } = decodeJwt(token);

  if (typeof exp !== "number") {
    throw new Error("Token has no expiry");
  }

  return exp;
}

export function getBearerToken(authorizationHeader?: string | null) {
  if (!authorizationHeader) {
    return null;
  }

  const [scheme, token] = authorizationHeader.split(" ");

  if (scheme !== "Bearer" || !token) {
    return null;
  }

  return token;
}