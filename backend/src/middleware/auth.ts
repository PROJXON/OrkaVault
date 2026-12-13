/**
 * Authentication & Authorization Middleware
 *
 * RULE 4: Role middleware on every API route.
 * BUG 3 Defense: Every authenticated route re-fetches user.active from DB.
 * RULE 7: JWT tokens expire in 8 hours. Refresh tokens expire in 7 days.
 */

import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { prisma, Role } from "../lib/prismaClient";
import { pendingAcceptances, PendingAcceptance } from "../services/legalAcceptance";
import { ORKAAUTH_ENABLED } from "../config/orkaauth";
// Circular (orkaauthSession imports authCookieOptions / isTokenRevoked from
// here); safe because both sides only use each other inside functions.
import { resolveOrkaAuthSession } from "../services/orkaauthSession";
import type { OrkaAuthClaims } from "../services/orkaauthToken";

// The only authenticated endpoints reachable while a policy (Terms, Privacy,
// System Use Notice) is pending: what the gate itself needs (logout and
// csrf don't use requireAuth, so they're always reachable).
const LEGAL_GATE_ALLOWED_URLS = ["/api/auth/me", "/api/auth/acknowledge"];


// No insecure hardcoded fallback: a deployment that forgets to set either
// of these would otherwise sign/verify tokens with a secret that's public
// in this source tree, letting anyone forge a valid access or refresh
// token for any userId. Fail loudly at startup instead.
const rawJwtSecret = process.env.JWT_SECRET;
const rawJwtRefreshSecret = process.env.JWT_REFRESH_SECRET;

if (!rawJwtSecret || !rawJwtRefreshSecret) {
  throw new Error(
    "JWT_SECRET and JWT_REFRESH_SECRET must both be set in the environment. " +
      "Copy backend/.env.example to .env and fill in strong random values for both " +
      "— refusing to start with an insecure default secret.",
  );
}

export const JWT_SECRET: string = rawJwtSecret;
const JWT_REFRESH_SECRET: string = rawJwtRefreshSecret;

// Shared attributes for every auth-related cookie (access, refresh, CSRF).
// Production is cross-site (frontend and API on different domains), so the
// cookies must be sameSite "none" + secure; middleware/csrf.ts is what
// compensates for that. clearCookie() needs these same attributes too.
export const authCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: (process.env.NODE_ENV === "production" ? "none" : "lax") as "none" | "lax",
});

export interface JwtPayload {
  userId: string;
  email: string;
  role: Role;
}

export interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    email: string;
    name: string;
    role: Role;
    active: boolean;
    notificationsOn: boolean;
    googleId: string | null;
    startDate: Date;
    endDate: Date | null;
    avatarUrl: string | null;
    favorites: string[];
    managedCollections: any[];
    clearanceLevel: string | null;
    mfaEnabled: boolean;
    // Admin-forced re-enrollment pending: held at MFA setup like !mfaEnabled.
    mfaResetRequired: boolean;
  };
  // Computed once per request by requireAuth (GET /auth/me returns it).
  pendingAcceptances?: PendingAcceptance[];
  // ORKAAUTH_ENABLED only: the verified OrkaAuth access token and its claims
  // (step-up checks, in-app role changes). Never sent to the browser.
  orkaauth?: { claims: OrkaAuthClaims; accessToken: string };
}

/**
 * Generate an access token (8-hour expiry).
 */
export function generateAccessToken(payload: JwtPayload): string {
  return jwt.sign(payload, process.env.JWT_SECRET as string, { expiresIn: "8h" });
}

/**
 * Generate a refresh token (7-day expiry).
 */
export function generateRefreshToken(payload: JwtPayload): string {
  return jwt.sign(payload, process.env.JWT_REFRESH_SECRET as string, { expiresIn: "7d" });
}

/**
 * Verify an access token.
 */
export function verifyAccessToken(token: string): JwtPayload {
  return jwt.verify(token, process.env.JWT_SECRET as string) as JwtPayload;
}

/**
 * Verify a refresh token.
 */
export function verifyRefreshToken(token: string): JwtPayload {
  return jwt.verify(token, process.env.JWT_REFRESH_SECRET as string) as JwtPayload;
}

/**
 * True when a token was issued before the user's tokensValidAfter (set by
 * the admin forced MFA reset), i.e. the session was signed out. Every path
 * that accepts an access or refresh token must check this.
 */
export function isTokenRevoked(
  decoded: { iat?: number },
  user: { tokensValidAfter: Date | null },
): boolean {
  if (!user.tokensValidAfter) return false;
  if (typeof decoded.iat !== "number") return true;
  return decoded.iat * 1000 < user.tokensValidAfter.getTime();
}

/**
 * True when the user has a usable, current second factor: MFA is on and no
 * admin-forced re-enrollment is pending. Anything short of that is held at
 * MFA setup (requireAuth) and refused on the non-requireAuth paths (SSE,
 * Discord).
 */
export function hasCurrentMfa(user: { mfaEnabled: boolean; mfaResetRequired: boolean }): boolean {
  return user.mfaEnabled && !user.mfaResetRequired;
}

/**
 * Authentication middleware.
 * Extracts JWT from Authorization header, validates it,
 * then re-fetches the user from the database to ensure they are still active.
 *
 * BUG 3 DEFENSE: Never trust the JWT's active claim — always re-check DB.
 */
export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (ORKAAUTH_ENABLED) {
      await requireOrkaAuthSession(req, res, next);
      return;
    }

    const token = req.cookies?.accessToken;
    if (!token) {
      res
        .status(401)
        .json({ error: "Authentication required. No access token provided." });
      return;
    }

    let decoded: JwtPayload;

    try {
      decoded = verifyAccessToken(token);
    } catch (err) {
      res.status(401).json({ error: "Invalid or expired token." });
      return;
    }

    // Reject MFA-challenge tokens here. /api/auth/login and /api/auth/google
    // sign a short-lived tempToken (userId + purpose: "mfa_verification")
    // with this same JWT_SECRET so /api/auth/mfa/verify can validate it —
    // but a real access token (see JwtPayload) never carries a `purpose`
    // claim. Without this check, a tempToken passes verifyAccessToken like
    // any other valid token and would grant full API access before the
    // second factor is ever provided.
    if ((decoded as JwtPayload & { purpose?: string }).purpose) {
      res.status(401).json({ error: "Invalid or expired token." });
      return;
    }

    // BUG 3: Re-fetch user from DB to check active status
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      include: { managedCollections: true },
    });

    if (!user) {
      res.status(401).json({ error: "User not found." });
      return;
    }

    // Signed out by the admin forced MFA reset: 401 sends the client to
    // /auth/refresh, which refuses too, so the user has to sign in again.
    if (isTokenRevoked(decoded as JwtPayload & { iat?: number }, user)) {
      res.status(401).json({ error: "Your session has ended. Please sign in again." });
      return;
    }

    if (!user.active) {
      res.status(403).json({
        error:
          "Your account is pending admin approval or has been deactivated.",
      });
      return;
    }

    // Attach fresh user data to request
    req.user = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      active: user.active,
      notificationsOn: user.notificationsOn,
      googleId: user.googleId,
      startDate: user.startDate,
      endDate: user.endDate,
      avatarUrl: user.avatarUrl,
      favorites: user.favorites,
      managedCollections: user.managedCollections,
      clearanceLevel: user.clearanceLevel,
      mfaEnabled: user.mfaEnabled,
      mfaResetRequired: user.mfaResetRequired,
    };

    const cleanUrl = req.originalUrl.split("?")[0];

    // Policy gate (NEW-FEAT §3.2, AC-8 b; Phase 4b): until every required
    // Terms / Privacy / System Use Notice version is accepted, nothing but
    // the gate's own calls is allowed. Checked before MFA so the order
    // matches the frontend gate. The frontend gate is UX only; this is the
    // actual enforcement.
    const pending = await pendingAcceptances(user.id);
    req.pendingAcceptances = pending;
    if (pending.length > 0 && !LEGAL_GATE_ALLOWED_URLS.includes(cleanUrl)) {
      res.status(403).json({
        error: "You must review and accept the updated policies before continuing.",
        legalAcknowledgmentRequired: true,
        pendingAcceptances: pending,
      });
      return;
    }

    // If user does not have MFA enabled, or an admin required a new MFA
    // enrollment, restrict them to MFA setup and basic profile endpoints.
    // /acknowledge is here because the System Use Notice gate comes before MFA setup.
    const allowedUrls = [
      "/api/auth/me",
      "/api/auth/acknowledge",
      "/api/auth/mfa/setup",
      "/api/auth/mfa/enable",
      "/api/auth/logout",
      "/api/profile/me",
      "/api/departments"
    ];

    if (!hasCurrentMfa(user) && !allowedUrls.includes(cleanUrl)) {
      res.status(403).json({
        error: user.mfaResetRequired
          ? "An administrator requires you to set up a new MFA authenticator before you can continue."
          : "Two-Factor Authentication (MFA) setup is required before you can access this resource.",
        mfaSetupRequired: true,
        mfaResetRequired: user.mfaResetRequired,
      });
      return;
    }

    next();
  } catch (error) {
    console.error("[Auth] Middleware error:", error);
    res.status(500).json({ error: "Authentication service error." });
  }
}

/**
 * requireAuth with ORKAAUTH_ENABLED on (Phase 11b §4). The session comes
 * from the OrkaAuth cookies (refreshed when needed, services/
 * orkaauthSession.ts); role, clearance, international access and department
 * come from the verified token's groups, so every requireRole,
 * isAccountInManagerScope and clearance check works unchanged. MFA is
 * OrkaAuth's (every token is aal2), so there is no MFA-setup hold here.
 * The policy gate stays: acceptance is OrkaVault's.
 */
async function requireOrkaAuthSession(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const session = await resolveOrkaAuthSession(req, res);
  if (!session.ok) {
    res.status(session.status).json({ error: session.error, ...(session.code && { code: session.code }) });
    return;
  }
  const { user, access } = session;

  // Deactivated locally (webhook user.disabled / offboarded, or the
  // offboarding cron): held until a full sign-in through OrkaAuth.
  if (!user.active) {
    res.status(403).json({ error: "Your account has been deactivated." });
    return;
  }

  req.orkaauth = { claims: session.claims, accessToken: session.accessToken };
  req.user = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: access.role,
    active: user.active,
    notificationsOn: user.notificationsOn,
    googleId: user.googleId,
    startDate: user.startDate,
    endDate: user.endDate,
    avatarUrl: user.avatarUrl,
    favorites: user.favorites,
    managedCollections: user.managedCollections,
    clearanceLevel: access.clearanceLevel,
    // Every OrkaAuth token is aal2: the second factor was checked there.
    mfaEnabled: true,
    mfaResetRequired: false,
  };

  const cleanUrl = req.originalUrl.split("?")[0];
  const pending = await pendingAcceptances(user.id);
  req.pendingAcceptances = pending;
  if (pending.length > 0 && !LEGAL_GATE_ALLOWED_URLS.includes(cleanUrl)) {
    res.status(403).json({
      error: "You must review and accept the updated policies before continuing.",
      legalAcknowledgmentRequired: true,
      pendingAcceptances: pending,
    });
    return;
  }

  next();
}

/**
 * Role authorization middleware factory.
 * Usage: requireRole('ADMIN'), requireRole('MANAGER', 'ADMIN')
 *
 * RULE 4: Never trust the frontend to enforce permissions.
 */
export function requireRole(...roles: Role[]) {
  return (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ): void => {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }

    if (!roles.includes(req.user.role)) {
      res
        .status(403)
        .json({ error: `Forbidden. Required role: ${roles.join(" or ")}.` });
      return;
    }

    next();
  };
}

/**
 * Collection-scoping check for Manager-reachable routes that act on an
 * Account (reveal, approve/deny, health re-check, etc).
 *
 * ADMIN is unrestricted. MANAGER is limited to accounts whose
 * `collectionId` is one of their assigned `managedCollections` — an
 * account with no collection assigned is out of scope for every manager
 * (only ADMIN can act on unassigned accounts). Any other role is denied;
 * callers are expected to have already handled USER-role logic (e.g.
 * AccessGrant checks) separately.
 */
export function isAccountInManagerScope(
  user: AuthenticatedRequest["user"],
  accountCollectionId: string | null | undefined,
): boolean {
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  if (user.role !== "MANAGER") return false;
  if (!accountCollectionId) return false;
  return user.managedCollections.some((c: any) => c.id === accountCollectionId);
}
