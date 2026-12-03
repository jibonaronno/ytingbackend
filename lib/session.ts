import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { NextApiRequest, NextApiResponse } from "next";

import { ACCESS_COOKIE, clearSessionCookies, readCookie, REFRESH_COOKIE, setSessionCookies } from "@/lib/cookies";
import type { CookieRequest } from "@/lib/cookies";
import { getEnv } from "@/lib/env";
import { HttpError } from "@/lib/errors";
import { getBearerToken, getTokenExpiry, signAccessToken, signRefreshToken, verifyAccessToken, verifyRefreshToken } from "@/lib/jwt";
import { createServerSupabaseClient } from "@/lib/supabase";
import type { DatabaseUserRecord, PublicUser, RefreshSessionRecord } from "@/lib/types";
import { getUserRecordById, isAccountActive, sanitizeUser } from "@/lib/users";

const SHORT_REFRESH_TOKEN_TTL = "1d";
const ROTATION_GRACE_MS = 30 * 1000;
const INVALID_REFRESH_TOKEN = "Invalid or expired refresh token";

export type SessionMode = "cookie" | "token";

export interface SessionMeta {
  userAgent?: string;
  ipAddress?: string;
}

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
  remember: boolean;
}

export interface RotatedSession extends SessionTokens {
  user: DatabaseUserRecord;
}

export interface ResolvedSession {
  user: PublicUser;
  sessionId: string;
  record: DatabaseUserRecord;
}

function hashTokenId(jti: string) {
  return createHash("sha256").update(jti).digest("hex");
}

// Deterministic so that concurrent rotations of the same token produce the same successor.
function deriveNextJti(sessionId: string, jti: string) {
  return createHmac("sha256", getEnv().JWT_REFRESH_SECRET).update(`${sessionId}:${jti}`).digest("hex");
}

function invalidRefreshToken() {
  return new HttpError(401, INVALID_REFRESH_TOKEN);
}

function isSessionLive(session: RefreshSessionRecord) {
  return !session.revoked_at && new Date(session.expires_at).getTime() > Date.now();
}

async function signSessionTokens(user: DatabaseUserRecord, sessionId: string, jti: string, refreshExpiresIn: string | number) {
  const claims = {
    email: user.email,
    isAdmin: user.is_admin,
    sid: sessionId,
    sub: user.user_id,
    username: user.username,
  };

  const [accessToken, refreshToken] = await Promise.all([
    signAccessToken(claims),
    signRefreshToken({ ...claims, jti }, { expiresIn: refreshExpiresIn }),
  ]);

  return {
    accessToken,
    refreshExpiresAt: new Date(getTokenExpiry(refreshToken) * 1000).toISOString(),
    refreshToken,
  };
}

function refreshTtl(remember: boolean) {
  return remember ? getEnv().REFRESH_TOKEN_TTL : SHORT_REFRESH_TOKEN_TTL;
}

async function getSessionRow(sessionId: string): Promise<RefreshSessionRecord | null> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase.from("refresh_sessions").select("*").eq("session_id", sessionId).maybeSingle();

  if (error) {
    throw error;
  }

  return data as RefreshSessionRecord | null;
}

/** Revokes the session; resolves to true when it was live (not revoked, not expired) until now. */
async function revokeSessionRow(sessionId: string, userId?: string): Promise<boolean> {
  const supabase = createServerSupabaseClient();
  let query = supabase.from("refresh_sessions").update({ revoked_at: new Date().toISOString() }).eq("session_id", sessionId).is("revoked_at", null);

  if (userId) {
    query = query.eq("user_id", userId);
  }

  const { data, error } = await query.select("expires_at");

  if (error) {
    throw error;
  }

  return (data ?? []).some((row) => new Date(row.expires_at).getTime() > Date.now());
}

function firstHeader(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

/** User agent and client IP (first `x-forwarded-for` entry) of a request. */
export function getSessionMeta(req: IncomingMessage): SessionMeta {
  const forwardedFor = firstHeader(req.headers["x-forwarded-for"]);

  return {
    ipAddress: forwardedFor?.split(",")[0]?.trim() || undefined,
    userAgent: firstHeader(req.headers["user-agent"]) || undefined,
  };
}

export async function createSession(user: DatabaseUserRecord, meta: { remember: boolean; userAgent?: string; ipAddress?: string }): Promise<SessionTokens> {
  const sessionId = randomUUID();
  const jti = randomBytes(32).toString("hex");
  const tokens = await signSessionTokens(user, sessionId, jti, refreshTtl(meta.remember));
  const supabase = createServerSupabaseClient();

  const { error } = await supabase.from("refresh_sessions").insert({
    expires_at: tokens.refreshExpiresAt,
    ip_address: meta.ipAddress ?? null,
    remember: meta.remember,
    session_id: sessionId,
    token_hash: hashTokenId(jti),
    user_agent: meta.userAgent ?? null,
    user_id: user.user_id,
  });

  if (error) {
    throw error;
  }

  return {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    remember: meta.remember,
    sessionId,
  };
}

export async function rotateSession(refreshToken: string, meta?: { userAgent?: string; ipAddress?: string }): Promise<RotatedSession> {
  const payload = await verifyRefreshToken(refreshToken).catch(() => null);

  if (!payload) {
    throw invalidRefreshToken();
  }

  const sessionId = payload.sid;
  const [initialSession, user] = await Promise.all([getSessionRow(sessionId), getUserRecordById(payload.sub)]);
  let session = initialSession;

  if (!session || session.user_id !== payload.sub || !isSessionLive(session) || !user) {
    throw invalidRefreshToken();
  }

  if (!isAccountActive(user)) {
    throw new HttpError(400, "Account is inactive");
  }

  const activeUser = user;
  const presentedHash = hashTokenId(payload.jti);
  const nextJti = deriveNextJti(sessionId, payload.jti);
  const nextHash = hashTokenId(nextJti);
  const result = (tokens: { accessToken: string; refreshToken: string }, remember: boolean): RotatedSession => ({
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    remember,
    sessionId,
    user: activeUser,
  });

  if (presentedHash === session.token_hash) {
    const tokens = await signSessionTokens(activeUser, sessionId, nextJti, refreshTtl(session.remember));
    const now = new Date().toISOString();
    const supabase = createServerSupabaseClient();

    // Compare-and-swap: only one concurrent request can move token_hash forward.
    const { data, error } = await supabase
      .from("refresh_sessions")
      .update({
        expires_at: tokens.refreshExpiresAt,
        last_used_at: now,
        previous_token_hash: presentedHash,
        rotated_at: now,
        token_hash: nextHash,
        ...(meta?.ipAddress ? { ip_address: meta.ipAddress } : {}),
        ...(meta?.userAgent ? { user_agent: meta.userAgent } : {}),
      })
      .eq("session_id", sessionId)
      .eq("token_hash", presentedHash)
      .is("revoked_at", null)
      .select("session_id");

    if (error) {
      throw error;
    }

    if (data && data.length > 0) {
      return result(tokens, session.remember);
    }

    // Another request rotated (or revoked) this session first.
    session = await getSessionRow(sessionId);

    if (!session || !isSessionLive(session)) {
      throw invalidRefreshToken();
    }
  }

  const rotatedAt = session.rotated_at ? new Date(session.rotated_at).getTime() : Number.NaN;
  const withinGrace = Date.now() - rotatedAt <= ROTATION_GRACE_MS;

  if (presentedHash === session.previous_token_hash && withinGrace) {
    if (nextHash !== session.token_hash) {
      throw invalidRefreshToken();
    }

    // The successor was already stored by the winning request; reissue it with the row's expiry.
    const expiresAt = Math.floor(new Date(session.expires_at).getTime() / 1000);
    const tokens = await signSessionTokens(activeUser, sessionId, nextJti, expiresAt);

    return result(tokens, session.remember);
  }

  // An older token, or the previous one after the grace window: treat as token theft.
  await revokeSessionRow(sessionId);
  throw invalidRefreshToken();
}

/** Revokes a session; resolves to true when it was live until now. */
export async function revokeSession(sessionId: string, userId?: string) {
  return revokeSessionRow(sessionId, userId);
}

export async function revokeAllUserSessions(userId: string, options?: { exceptSessionId?: string }) {
  const supabase = createServerSupabaseClient();
  let query = supabase.from("refresh_sessions").update({ revoked_at: new Date().toISOString() }).eq("user_id", userId).is("revoked_at", null);

  if (options?.exceptSessionId) {
    query = query.neq("session_id", options.exceptSessionId);
  }

  const { error } = await query;

  if (error) {
    throw error;
  }
}

/**
 * Revokes the session a refresh token belongs to. Returns null without throwing
 * when the token is invalid; database errors still throw. `wasLive` tells whether
 * the session was still live (not revoked, not expired) before this call.
 */
export async function revokeSessionByRefreshToken(refreshToken: string): Promise<{ sessionId: string; userId: string; wasLive: boolean } | null> {
  const payload = await verifyRefreshToken(refreshToken).catch(() => null);

  if (!payload) {
    return null;
  }

  const wasLive = await revokeSessionRow(payload.sid, payload.sub);

  return { sessionId: payload.sid, userId: payload.sub, wasLive };
}

export function getSessionMode(body: unknown): SessionMode {
  return typeof body === "object" && body !== null && (body as Record<string, unknown>).session === "cookie" ? "cookie" : "token";
}

export async function issueSession(
  user: DatabaseUserRecord,
  req: NextApiRequest,
  res: NextApiResponse,
  options?: { mode?: SessionMode; remember?: boolean },
): Promise<{ user: PublicUser; accessToken?: string; refreshToken?: string }> {
  const meta = getSessionMeta(req);

  if (options?.mode === "cookie") {
    const remember = options.remember === true;
    const session = await createSession(user, { ...meta, remember });

    setSessionCookies(res, session, { remember });

    return { user: sanitizeUser(user) };
  }

  const session = await createSession(user, { ...meta, remember: true });

  return {
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    user: sanitizeUser(user),
  };
}

/**
 * Resolves the caller's session from the Bearer header or session cookies,
 * rotating the refresh cookie when the access token is missing or expired.
 * Returns null for any authentication failure; infrastructure errors throw.
 */
export async function resolveSession(req: CookieRequest, res: ServerResponse): Promise<ResolvedSession | null> {
  const accessToken = getBearerToken(firstHeader(req.headers.authorization)) ?? readCookie(req, ACCESS_COOKIE);
  const refreshCookie = readCookie(req, REFRESH_COOKIE);
  const payload = accessToken ? await verifyAccessToken(accessToken).catch(() => null) : null;

  if (payload) {
    const [session, user] = await Promise.all([getSessionRow(payload.sid), getUserRecordById(payload.sub)]);

    if (!session || session.user_id !== payload.sub || !isSessionLive(session) || !user || !isAccountActive(user)) {
      if (refreshCookie) {
        clearSessionCookies(res);
      }

      return null;
    }

    return { record: user, sessionId: payload.sid, user: sanitizeUser(user) };
  }

  if (!refreshCookie) {
    return null;
  }

  try {
    const rotated = await rotateSession(refreshCookie, getSessionMeta(req));

    setSessionCookies(res, rotated, { remember: rotated.remember });

    return { record: rotated.user, sessionId: rotated.sessionId, user: sanitizeUser(rotated.user) };
  } catch (error) {
    if (error instanceof HttpError) {
      clearSessionCookies(res);
      return null;
    }

    throw error;
  }
}