/**
 * OrkaAuth token checks (Phase 11b §2). Port of the reference app's
 * token.js; every rule is from OrkaAuth's GUIDE.md §3–4.
 *
 * jose is ESM-only, and this backend compiles to CommonJS. It is loaded
 * lazily (Node's require(esm)) the first time a token is checked, so with
 * ORKAAUTH_ENABLED off it is never loaded at all.
 */
import type { JWTPayload, JWTVerifyGetKey } from "jose";
import type { Role } from "../lib/prismaClient";
import { orkaAuthConfig, ORKAAUTH_SLUG } from "../config/orkaauth";

type Jose = typeof import("jose");
let jose: Jose | null = null;
function loadJose(): Jose {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  jose ??= require("jose") as Jose;
  return jose;
}

let jwks: JWTVerifyGetKey | null = null;
/** Keys only from the configured JWKS URL, cached; refetched on an unknown kid. */
function keys(): JWTVerifyGetKey {
  jwks ??= loadJose().createRemoteJWKSet(new URL(orkaAuthConfig().jwksUrl));
  return jwks;
}

const ALGORITHMS = ["ES256"];

export class OrkaAuthTokenError extends Error {}

export interface AmrEntry {
  method?: unknown;
  timestamp?: unknown;
}

/** A verified OrkaAuth access token's claims. */
export interface OrkaAuthClaims extends JWTPayload {
  sub: string;
  iat: number;
  exp: number;
  aal: "aal2";
  client_id: string;
  groups: string[];
  email?: string;
  session_id?: string;
  amr?: AmrEntry[];
}

/**
 * Every check in GUIDE §3: signature from the JWKS only, alg pinned to
 * ES256, iss, aud === slug (a string, not an array), client_id, exp, aal2,
 * and a non-empty string array of groups. Throws on any failure.
 */
export async function verifyOrkaAuthAccessToken(token: string): Promise<OrkaAuthClaims> {
  const config = orkaAuthConfig();
  const { payload } = await loadJose().jwtVerify(token, keys(), {
    algorithms: ALGORITHMS,
    issuer: config.issuer,
    audience: ORKAAUTH_SLUG,
    requiredClaims: ["sub", "exp", "iat", "aal", "client_id", "groups"],
  });
  if (payload.aud !== ORKAAUTH_SLUG) throw new OrkaAuthTokenError("aud");
  if (payload.client_id !== config.clientId) throw new OrkaAuthTokenError("client_id");
  if (payload.aal !== "aal2") throw new OrkaAuthTokenError("aal");
  const groups = payload.groups;
  if (!Array.isArray(groups) || groups.length === 0 || !groups.every((g) => typeof g === "string")) {
    throw new OrkaAuthTokenError("groups");
  }
  if (typeof payload.sub !== "string" || typeof payload.iat !== "number") throw new OrkaAuthTokenError("sub");
  return payload as OrkaAuthClaims;
}

/** ID token (GUIDE §2 step 4): same iss, aud = the client id, nonce = the stored one. */
export async function verifyOrkaAuthIdToken(token: string, nonce: string): Promise<JWTPayload> {
  const config = orkaAuthConfig();
  const { payload } = await loadJose().jwtVerify(token, keys(), {
    algorithms: ALGORITHMS,
    issuer: config.issuer,
    audience: config.clientId,
    requiredClaims: ["sub", "nonce"],
  });
  if (payload.nonce !== nonce) throw new OrkaAuthTokenError("nonce");
  return payload;
}

/** Unix seconds of the token's last TOTP check, or null (GUIDE §8). */
export function totpVerifiedAt(claims: { amr?: unknown }): number | null {
  const entry = Array.isArray(claims.amr)
    ? (claims.amr as AmrEntry[]).find((item) => item?.method === "totp")
    : undefined;
  return typeof entry?.timestamp === "number" ? entry.timestamp : null;
}

/** True when the token's TOTP check is at most maxAgeSeconds old (and not from the future). */
export function hasFreshTotp(claims: { amr?: unknown }, maxAgeSeconds: number): boolean {
  const at = totpVerifiedAt(claims);
  const now = Math.floor(Date.now() / 1000);
  return at !== null && now - at <= maxAgeSeconds && at <= now + 60;
}

// ─── Groups → OrkaVault access ──────────────────────────────────────────

export const GROUP = {
  OWNER: "OrkaVault-Owner",
  ADMIN: "OrkaVault-Admin",
  MANAGER: "OrkaVault-Manager",
  USER: "OrkaVault-User",
  INTERNATIONAL: "OrkaVault-International",
} as const;

/** Highest held wins: the list is in ascending order. */
export const CLEARANCE_GROUPS: ReadonlyArray<{ group: string; level: string }> = [
  { group: "OrkaVault-Clearance-Standard", level: "Tier 1 - Standard" },
  { group: "OrkaVault-Clearance-Elevated", level: "Tier 2 - Elevated" },
  { group: "OrkaVault-Clearance-Executive", level: "Tier 3 - Executive" },
];

export const UNSPECIFIED_DEPARTMENT = "Unspecified";

/**
 * A department name's org group, the same way OrkaAuth's import made it
 * (import-orkavault.mjs `pascal`): "Human Resources" → "Org-HumanResources".
 */
export function departmentGroup(name: string): string {
  return (
    "Org-" +
    name
      .split(/[^A-Za-z0-9]+/)
      .filter(Boolean)
      .map((w) => w[0].toUpperCase() + w.slice(1))
      .join("")
  );
}

export interface OrkaVaultAccess {
  role: Role;
  clearanceLevel: string | null;
  internationalAccess: boolean;
  department: string;
}

/**
 * The one place groups become permissions (GUIDE §4). Exact string matches
 * only. Returns null when the token holds no OrkaVault role group
 * (Owner/Admin/Manager/User): that is no access.
 */
export function groupsToAccess(groups: readonly string[], departmentNames: readonly string[]): OrkaVaultAccess | null {
  const has = (g: string) => groups.includes(g);

  let role: Role | null = null;
  if (has(GROUP.OWNER) || has(GROUP.ADMIN)) role = "ADMIN";
  else if (has(GROUP.MANAGER)) role = "MANAGER";
  else if (has(GROUP.USER)) role = "USER";
  if (!role) return null;

  let clearanceLevel: string | null = null;
  for (const c of CLEARANCE_GROUPS) if (has(c.group)) clearanceLevel = c.level;

  // Several Org- groups: the first department name (alphabetical) wins, so
  // the result never depends on the token's group order.
  const department =
    [...departmentNames].sort().find((name) => has(departmentGroup(name))) ?? UNSPECIFIED_DEPARTMENT;

  return { role, clearanceLevel, internationalAccess: has(GROUP.INTERNATIONAL), department };
}
