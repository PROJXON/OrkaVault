/**
 * OrkaAuth sign-in settings (Phase 11b). Port of the OrkaAuth reference
 * app's config.js; the contract is OrkaAuth's src/integration/GUIDE.md.
 *
 * ORKAAUTH_ENABLED is the cutover switch. Unset or anything but "true" =
 * today's local login, unchanged: nothing else in this file is read, and
 * no OrkaAuth route is mounted. Rollback = turn it off.
 *
 * With the flag on, a missing required value stops startup: a half-set
 * config must never fall back to the local login.
 */

import type { Request, Response, NextFunction } from "express";

export const ORKAAUTH_ENABLED = process.env.ORKAAUTH_ENABLED === "true";

/**
 * Router-level guard for the local-login routes OrkaAuth replaces
 * (§5): with the flag on they answer exactly as if they didn't exist
 * (`next("router")` leaves the router, so Express's own 404 answers).
 * With the flag off it is a no-op.
 */
export function absentWhenOrkaAuth(_req: Request, _res: Response, next: NextFunction): void {
  if (ORKAAUTH_ENABLED) next("router");
  else next();
}

/** The app slug registered in OrkaAuth. It is the access token's `aud`. */
export const ORKAAUTH_SLUG = "orkavault";

/** Step-up window: an action that needs a fresh TOTP accepts one this recent (GUIDE §8). */
export const STEP_UP_MAX_AGE_SECONDS = 300;

export interface OrkaAuthConfig {
  issuer: string;
  authorizeUrl: string;
  tokenUrl: string;
  jwksUrl: string;
  adminApiUrl: string;
  externalApiUrl: string;
  portalUrl: string;
  clientId: string;
  redirectUri: string;
  /** Where the browser app lives (FRONTEND_URL): sign-in ends there. */
  frontendUrl: string;
  webhookSecret: string;
  /** Optional until cutover step 8; null = sign-up approvals not configured. */
  signupKey: string | null;
}

const trimSlash = (url: string) => url.replace(/\/+$/, "");

function load(): OrkaAuthConfig {
  const env = process.env;
  const missing: string[] = [];
  const required = (name: string): string => {
    const value = env[name]?.trim();
    if (!value) missing.push(name);
    return value ?? "";
  };

  const issuer = trimSlash(required("ORKAAUTH_ISSUER"));
  const portalUrl = trimSlash(required("ORKAAUTH_PORTAL_URL"));
  const clientId = required("ORKAAUTH_CLIENT_ID");
  const redirectUri = required("ORKAAUTH_REDIRECT_URI");
  const webhookSecret = required("ORKAAUTH_WEBHOOK_SECRET");
  const frontendUrl = trimSlash(required("FRONTEND_URL"));

  if (missing.length > 0) {
    throw new Error(
      `ORKAAUTH_ENABLED is true but ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not set. ` +
        "Refusing to start: set them, or turn ORKAAUTH_ENABLED off to use the local sign-in.",
    );
  }
  if (!webhookSecret.startsWith("whsec_")) {
    throw new Error("ORKAAUTH_WEBHOOK_SECRET must be the whole whsec_… value from OrkaAuth's Webhook tab.");
  }
  // Exact-match redirect URI (GUIDE §1): validate the shape once here.
  const redirect = new URL(redirectUri);
  if (redirect.search || redirect.hash) {
    throw new Error("ORKAAUTH_REDIRECT_URI must have no query string or fragment.");
  }

  // The backend may reach OrkaAuth at a different address than the browser
  // (containers); the issuer string in tokens stays ORKAAUTH_ISSUER.
  const backend = trimSlash(env.ORKAAUTH_BACKEND_URL?.trim() || issuer);
  const functions = backend.replace(/\/auth\/v1$/, "/functions/v1");
  const signupKey = env.ORKAAUTH_SIGNUP_KEY?.trim() || null;

  return {
    issuer,
    authorizeUrl: `${issuer}/oauth/authorize`,
    tokenUrl: `${backend}/oauth/token`,
    jwksUrl: `${backend}/.well-known/jwks.json`,
    adminApiUrl: `${functions}/admin`,
    externalApiUrl: `${functions}/external`,
    portalUrl,
    clientId,
    redirectUri: redirect.href,
    frontendUrl,
    webhookSecret,
    signupKey,
  };
}

let cached: OrkaAuthConfig | null = null;

/** The config. Only call it with the flag on; throws on a missing value. */
export function orkaAuthConfig(): OrkaAuthConfig {
  if (!ORKAAUTH_ENABLED) throw new Error("OrkaAuth is not enabled.");
  cached ??= load();
  return cached;
}

// Fail at startup, not at the first sign-in.
if (ORKAAUTH_ENABLED) orkaAuthConfig();
