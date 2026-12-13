/**
 * OrkaAuth sessions (Phase 11b §3–4). Port of the reference app's
 * session.js: the two httpOnly cookies, the token endpoint, refresh with
 * rotation, and the mirror of token groups onto the User row.
 *
 * Only used with ORKAAUTH_ENABLED on. Tokens live only in httpOnly cookies
 * (GUIDE §12): never in a response body, a URL or a log line.
 */
import { createHash } from "crypto";
import type { Request, Response } from "express";
import { prisma, Prisma } from "../lib/prismaClient";
import { orkaAuthConfig } from "../config/orkaauth";
import { authCookieOptions, isTokenRevoked } from "../middleware/auth";
import {
  groupsToAccess,
  OrkaAuthClaims,
  OrkaVaultAccess,
  verifyOrkaAuthAccessToken,
} from "./orkaauthToken";

const REFRESH_MAX_AGE_MS = 12 * 60 * 60 * 1000; // the reference app's value (GUIDE §2)
const FLOW_MAX_AGE_MS = 10 * 60 * 1000;
const TOKEN_TIMEOUT_MS = 10_000;

// ─── Cookies ────────────────────────────────────────────────────────────

/** `__Host-` prefixed whenever the cookies are Secure (production). */
export function cookieNames() {
  const prefix = authCookieOptions().secure ? "__Host-" : "";
  return {
    access: `${prefix}oa_at`,
    refresh: `${prefix}oa_rt`,
    flow: `${prefix}oa_oauth`,
    stepUp: `${prefix}oa_stepup`,
  };
}

/** authCookieOptions() plus Path=/ (required by the __Host- prefix). */
export function cookieOptions(maxAge?: number) {
  return { ...authCookieOptions(), path: "/", ...(maxAge !== undefined && { maxAge }) };
}

export const FLOW_COOKIE_MAX_AGE_MS = FLOW_MAX_AGE_MS;

export interface TokenSet {
  access_token: string;
  refresh_token: string;
  id_token?: string;
  expires_in: number;
}

export function setSession(res: Response, tokens: TokenSet): void {
  const names = cookieNames();
  const accessMaxAge = Math.max(1, Number(tokens.expires_in) || 600) * 1000;
  res.cookie(names.access, tokens.access_token, cookieOptions(accessMaxAge));
  res.cookie(names.refresh, tokens.refresh_token, cookieOptions(REFRESH_MAX_AGE_MS));
}

export function clearSession(res: Response): void {
  const names = cookieNames();
  res.clearCookie(names.access, cookieOptions());
  res.clearCookie(names.refresh, cookieOptions());
}

// ─── Token endpoint ─────────────────────────────────────────────────────

/** Thrown with the token endpoint's HTTP status (403 = no group for OrkaVault). */
export class TokenEndpointError extends Error {
  constructor(public status: number) {
    super(`token endpoint answered ${status}`);
  }
}

export async function tokenRequest(params: Record<string, string>): Promise<TokenSet> {
  const config = orkaAuthConfig();
  const response = await fetch(config.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ ...params, client_id: config.clientId }),
    signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
  });
  if (!response.ok) throw new TokenEndpointError(response.status);
  const tokens = (await response.json()) as Partial<TokenSet>;
  if (typeof tokens.access_token !== "string" || typeof tokens.refresh_token !== "string") {
    throw new Error("token endpoint reply is missing tokens");
  }
  return tokens as TokenSet;
}

// Refresh tokens rotate (GUIDE §2): a second exchange of the same one
// fails. The frontend fires several requests at once when the access token
// expires, so concurrent refreshes of one token share a single exchange,
// and its result is reused for a few seconds. Keyed by a hash, never the
// token itself.
const REFRESH_REUSE_MS = 10_000;
const refreshes = new Map<string, { at: number; result: Promise<Refreshed | null> }>();

interface Refreshed {
  tokens: TokenSet;
  claims: OrkaAuthClaims;
}

function refreshed(refreshToken: string): Promise<Refreshed | null> {
  const now = Date.now();
  for (const [key, entry] of refreshes) if (now - entry.at > REFRESH_REUSE_MS) refreshes.delete(key);
  const key = createHash("sha256").update(refreshToken).digest("hex");
  const existing = refreshes.get(key);
  if (existing) return existing.result;
  const result = (async () => {
    try {
      const tokens = await tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });
      return { tokens, claims: await verifyOrkaAuthAccessToken(tokens.access_token) };
    } catch {
      return null;
    }
  })();
  refreshes.set(key, { at: now, result });
  return result;
}

// ─── User mirror ────────────────────────────────────────────────────────

// Department names, for Org-<PascalCase> matching. A minute of staleness is
// fine: a renamed department shows the old name for at most that long.
const DEPARTMENT_CACHE_MS = 60_000;
let departmentCache: { at: number; names: string[] } | null = null;

async function departmentNames(): Promise<string[]> {
  if (departmentCache && Date.now() - departmentCache.at < DEPARTMENT_CACHE_MS) return departmentCache.names;
  const names = (await prisma.department.findMany({ select: { name: true } })).map((d) => d.name);
  departmentCache = { at: Date.now(), names };
  return names;
}

export async function accessFromClaims(claims: OrkaAuthClaims): Promise<OrkaVaultAccess | null> {
  return groupsToAccess(claims.groups, await departmentNames());
}

const userInclude = { managedCollections: true } as const;
type UserRow = NonNullable<Awaited<ReturnType<typeof findUser>>>;
const findUser = (id: string) => prisma.user.findUnique({ where: { id }, include: userInclude });

export type SyncResult =
  | { kind: "ok"; user: UserRow; access: OrkaVaultAccess; created: boolean }
  | { kind: "no_access" }
  | { kind: "email_in_use" };

const isUniqueViolation = (error: unknown) =>
  typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002";

/**
 * Finds the User row for the token's `sub` (import kept the ids, so `sub` =
 * User.id), creating it on first sign-in, and mirrors the token's groups
 * onto it so existing queries (e.g. "notify every admin") keep working.
 * OrkaAuth stays the source of truth: req.user always takes these values
 * from the token, never from the row.
 *
 * `signIn` (the callback only) also sets active = true and refreshes the
 * email. A request never reactivates a row: a local deactivation (a
 * webhook, the offboarding cron) holds until the next full sign-in.
 */
export async function syncUserFromClaims(claims: OrkaAuthClaims, signIn: boolean): Promise<SyncResult> {
  const access = await accessFromClaims(claims);
  if (!access) return { kind: "no_access" };
  const email = typeof claims.email === "string" && claims.email.includes("@") ? claims.email.trim().toLowerCase() : null;

  const existing = await findUser(claims.sub);
  if (!existing) {
    if (!email) return { kind: "no_access" };
    try {
      // Post-cutover sign-up. The token has no name claim, so the name is
      // the email until the user edits it in Profile.
      const user = await prisma.user.create({
        data: {
          id: claims.sub,
          email,
          name: email,
          passwordHash: null,
          active: true,
          revoked: false,
          ...access,
        },
        include: userInclude,
      });
      return { kind: "ok", user, access, created: true };
    } catch (error) {
      if (isUniqueViolation(error)) {
        // Another row (a different id) holds this email, e.g. a local
        // registration left pending at cutover. Never merge by email.
        const again = await findUser(claims.sub);
        if (again) return { kind: "ok", user: again, access, created: false };
        return { kind: "email_in_use" };
      }
      throw error;
    }
  }

  const data: Prisma.UserUpdateInput = {};
  if (existing.role !== access.role) data.role = access.role;
  if (existing.clearanceLevel !== access.clearanceLevel) data.clearanceLevel = access.clearanceLevel;
  if (existing.internationalAccess !== access.internationalAccess) data.internationalAccess = access.internationalAccess;
  if (existing.department !== access.department) data.department = access.department;
  if (signIn) {
    if (!existing.active) data.active = true;
    if (existing.revoked) data.revoked = false;
  }
  if (Object.keys(data).length === 0 && !(signIn && email && email !== existing.email)) {
    return { kind: "ok", user: existing, access, created: false };
  }

  let user = Object.keys(data).length
    ? await prisma.user.update({ where: { id: existing.id }, data, include: userInclude })
    : existing;
  if (signIn && email && email !== user.email) {
    // Display only (GUIDE §5); skipped when another row holds the address.
    user = await prisma.user
      .update({ where: { id: existing.id }, data: { email }, include: userInclude })
      .catch((error) => {
        if (isUniqueViolation(error)) return user;
        throw error;
      });
  }
  return { kind: "ok", user, access, created: false };
}

// ─── Per-request session ────────────────────────────────────────────────

export type SessionResult =
  | { ok: true; claims: OrkaAuthClaims; accessToken: string; user: UserRow; access: OrkaVaultAccess }
  | { ok: false; status: 401 | 403 | 503; error: string; code?: string };

const SIGNED_OUT: SessionResult = { ok: false, status: 401, error: "Your session has ended. Please sign in again." };
const ORKAAUTH_UNREACHABLE: SessionResult = {
  ok: false,
  status: 503,
  error: "OrkaVault can't confirm your sign-in with OrkaAuth right now. Try again in a moment.",
  code: "orkaauth_unavailable",
};

const LIVENESS_TIMEOUT_MS = 5000;

/**
 * Is this OrkaAuth session still alive right now? OrkaAuth's
 * `GET <admin API>/session` answers 200 only while the session row exists,
 * the account is active and not banned. Asked on every request (owner
 * decision 2026-12-08), so a sign-out, "Sign out everywhere", disable or
 * offboarding ends OrkaVault access at once, without waiting for the
 * webhook or the token's 10-minute lifetime.
 * "ended" on 401/403; "unknown" when OrkaAuth can't be reached (fail closed).
 */
export async function sessionAlive(accessToken: string): Promise<"alive" | "ended" | "unknown"> {
  try {
    const response = await fetch(`${orkaAuthConfig().adminApiUrl}/session`, {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(LIVENESS_TIMEOUT_MS),
    });
    if (response.ok) return "alive";
    if (response.status === 401 || response.status === 403) return "ended";
    console.error(JSON.stringify({ event: "orkaauth.session.check_failed", status: response.status }));
    return "unknown";
  } catch (error) {
    console.error(JSON.stringify({ event: "orkaauth.session.check_failed", message: (error as Error).message }));
    return "unknown";
  }
}

/**
 * End every OrkaAuth session of the token's owner (portal + all apps):
 * OrkaAuth's `POST <admin API>/session/end`. True when OrkaAuth confirmed,
 * or the session was already gone (401). False when OrkaAuth couldn't be
 * reached, so the caller can say the sign-out is incomplete.
 */
export async function endOrkaAuthSessions(accessToken: string): Promise<boolean> {
  try {
    const response = await fetch(`${orkaAuthConfig().adminApiUrl}/session/end`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(LIVENESS_TIMEOUT_MS),
    });
    if (response.ok || response.status === 401) return true;
    console.error(JSON.stringify({ event: "orkaauth.signout.failed", status: response.status }));
    return false;
  } catch (error) {
    console.error(JSON.stringify({ event: "orkaauth.signout.failed", message: (error as Error).message }));
    return false;
  }
}

/** A session OrkaVault would accept, confirmed live with OrkaAuth. */
async function confirmed(res: Response, result: SessionResult): Promise<SessionResult> {
  if (!result.ok) return result;
  const state = await sessionAlive(result.accessToken);
  if (state === "alive") return result;
  if (state === "ended") {
    clearSession(res);
    return SIGNED_OUT;
  }
  return ORKAAUTH_UNREACHABLE;
}
const NO_ACCESS: SessionResult = {
  ok: false,
  status: 403,
  error: "You don't have access to OrkaVault. Ask its admin.",
  code: "orkaauth_no_access",
};

async function accept(claims: OrkaAuthClaims, accessToken: string): Promise<SessionResult | "revoked"> {
  const synced = await syncUserFromClaims(claims, false);
  if (synced.kind !== "ok") return NO_ACCESS;
  // The webhook cutoff (§6): a token issued before it forces a refresh.
  if (isTokenRevoked(claims, synced.user)) return "revoked";
  return { ok: true, claims, accessToken, user: synced.user, access: synced.access };
}

/**
 * The session for this request (GUIDE §2 "Refreshing", §3). Reads the
 * access cookie; when it is missing, invalid, expired or cut off, refreshes
 * with the refresh cookie (rotating it). Fails closed: a JWKS or token
 * endpoint failure is a 401, never a fallback to the local login.
 */
export async function resolveOrkaAuthSession(req: Request, res: Response): Promise<SessionResult> {
  const names = cookieNames();
  const access = req.cookies?.[names.access] as string | undefined;
  const refreshToken = req.cookies?.[names.refresh] as string | undefined;

  if (typeof access === "string" && access) {
    const claims = await verifyOrkaAuthAccessToken(access).catch(() => null);
    if (claims) {
      const result = await accept(claims, access);
      if (result !== "revoked") return confirmed(res, result);
    }
  }

  if (typeof refreshToken === "string" && refreshToken) {
    const result = await refreshed(refreshToken);
    if (result) {
      setSession(res, result.tokens);
      const accepted = await accept(result.claims, result.tokens.access_token);
      if (accepted !== "revoked") return confirmed(res, accepted);
    }
  }

  if (access || refreshToken) clearSession(res);
  return SIGNED_OUT;
}
