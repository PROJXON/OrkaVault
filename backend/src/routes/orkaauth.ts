/**
 * OrkaAuth sign-in (Phase 11b §3). Port of the reference app's oauth.js:
 * authorization code + PKCE (S256) run entirely by this backend; the
 * browser never sees a token (GUIDE §2).
 *
 * Mounted at /api/auth/orkaauth only when ORKAAUTH_ENABLED is on (index.ts).
 *
 *   GET  /login?next=   start sign-in (303 to OrkaAuth's authorize URL)
 *   GET  /callback      OrkaAuth redirects back here (ORKAAUTH_REDIRECT_URI)
 *   POST /logout        sign out of OrkaVault only (CSRF as every POST)
 *   GET  /stepup?next=  fresh TOTP at the portal, then sign in again
 *
 * Browser landing pages (frontend, Phase 11c): `/no-access` and
 * `/signed-out` (with `?error=signin_failed` after a failed sign-in).
 */
import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { Router, Request, Response } from "express";
import { prisma } from "../lib/prismaClient";
import { orkaAuthConfig } from "../config/orkaauth";
import { orkaAuthSignInLimiter } from "../middleware/rateLimit";
import { clearCsrfCookie } from "../middleware/csrf";
import { writeAuditSafe } from "../services/audit";
import {
  clearSession,
  cookieNames,
  cookieOptions,
  endOrkaAuthSessions,
  resolveOrkaAuthSession,
  FLOW_COOKIE_MAX_AGE_MS,
  setSession,
  syncUserFromClaims,
  tokenRequest,
  TokenEndpointError,
  TokenSet,
} from "../services/orkaauthSession";
import { OrkaAuthClaims, verifyOrkaAuthAccessToken, verifyOrkaAuthIdToken } from "../services/orkaauthToken";

const router = Router();

const random = () => randomBytes(32).toString("base64url");

/** A same-site path only: "/x", never "//host" or "/\host". Else "/". */
export function safeNext(value: unknown): string {
  return typeof value === "string" && value.length <= 512 && /^\/(?![/\\])[\x21-\x7e]*$/.test(value) ? value : "/";
}

function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

interface Flow {
  state: string;
  verifier: string;
  nonce: string;
  next: string;
}

function readFlow(raw: unknown): Flow | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const flow = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    return typeof flow.state === "string" &&
      typeof flow.verifier === "string" &&
      typeof flow.nonce === "string" &&
      typeof flow.next === "string"
      ? flow
      : null;
  } catch {
    return null;
  }
}

const frontend = (path: string) => `${orkaAuthConfig().frontendUrl}${path}`;
const FAILED_PATH = "/signed-out?error=signin_failed";
const NO_ACCESS_PATH = "/no-access";

/** The AuditLog userId FK must point at a real row: only pass a known sub. */
async function knownUserId(sub: string | undefined): Promise<string | null> {
  if (!sub) return null;
  const user = await prisma.user.findUnique({ where: { id: sub }, select: { id: true } }).catch(() => null);
  return user?.id ?? null;
}

async function refused(req: Request, reason: string, claims?: OrkaAuthClaims) {
  await writeAuditSafe({
    action: "ORKAAUTH_SIGNIN_REFUSED",
    userId: await knownUserId(claims?.sub),
    metadata: { reason, ...(claims?.session_id && { sessionId: claims.session_id }) },
    req,
  });
}

// GET /login?next= — PKCE S256 + state + nonce in a short httpOnly cookie,
// then 303 to OrkaAuth. A pending step-up (see /stepup) supplies `next`.
router.get("/login", orkaAuthSignInLimiter, (req: Request, res: Response) => {
  const config = orkaAuthConfig();
  const names = cookieNames();
  const pendingStepUp = req.cookies?.[names.stepUp];
  if (pendingStepUp) res.clearCookie(names.stepUp, cookieOptions());
  const flow: Flow = {
    state: random(),
    verifier: random(),
    nonce: random(),
    next: safeNext(pendingStepUp || req.query.next),
  };
  res.cookie(names.flow, Buffer.from(JSON.stringify(flow)).toString("base64url"), cookieOptions(FLOW_COOKIE_MAX_AGE_MS));
  const query = new URLSearchParams({
    response_type: "code",
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    code_challenge: createHash("sha256").update(flow.verifier).digest("base64url"),
    code_challenge_method: "S256",
    state: flow.state,
    nonce: flow.nonce,
    scope: "openid email",
  });
  res.redirect(303, `${config.authorizeUrl}?${query}`);
});

// GET /callback?code=&state= — state check, code exchange, both tokens
// verified, User row found or created and its access mirrored, cookies set.
router.get("/callback", orkaAuthSignInLimiter, async (req: Request, res: Response) => {
  const config = orkaAuthConfig();
  const names = cookieNames();
  const flow = readFlow(req.cookies?.[names.flow]);
  res.clearCookie(names.flow, cookieOptions());

  const { code, state, error } = req.query;
  if (!flow || typeof state !== "string" || !sameSecret(state, flow.state)) {
    await refused(req, "STALE_STATE");
    res.redirect(303, frontend(FAILED_PATH));
    return;
  }
  if (error || typeof code !== "string" || !code) {
    await refused(req, "NOT_COMPLETED");
    res.redirect(303, frontend(FAILED_PATH));
    return;
  }

  let tokens: TokenSet;
  try {
    tokens = await tokenRequest({
      grant_type: "authorization_code",
      code,
      redirect_uri: config.redirectUri,
      code_verifier: flow.verifier,
    });
  } catch (err) {
    // 403: the person holds no group for OrkaVault. No retry (GUIDE §2).
    if (err instanceof TokenEndpointError && err.status === 403) {
      await refused(req, "NO_ACCESS");
      res.redirect(303, frontend(NO_ACCESS_PATH));
      return;
    }
    console.error(JSON.stringify({ event: "orkaauth.signin.failed", step: "token", status: (err as TokenEndpointError).status ?? null }));
    await refused(req, "TOKEN_ENDPOINT");
    res.redirect(303, frontend(FAILED_PATH));
    return;
  }

  let claims: OrkaAuthClaims;
  try {
    claims = await verifyOrkaAuthAccessToken(tokens.access_token);
    if (typeof tokens.id_token !== "string") throw new Error("no id_token");
    const identity = await verifyOrkaAuthIdToken(tokens.id_token, flow.nonce);
    if (identity.sub !== claims.sub) throw new Error("id_token sub differs");
  } catch (err) {
    console.error(JSON.stringify({ event: "orkaauth.signin.failed", step: "verify", message: (err as Error).message }));
    await refused(req, "BAD_TOKEN");
    res.redirect(303, frontend(FAILED_PATH));
    return;
  }

  try {
    const synced = await syncUserFromClaims(claims, true);
    if (synced.kind !== "ok") {
      await refused(req, synced.kind === "email_in_use" ? "EMAIL_IN_USE" : "NO_ACCESS", claims);
      res.redirect(303, frontend(NO_ACCESS_PATH));
      return;
    }
    setSession(res, tokens);
    await writeAuditSafe({
      action: "ORKAAUTH_SIGNIN_SUCCESS",
      userId: synced.user.id,
      actorEmail: synced.user.email,
      metadata: { ...(claims.session_id && { sessionId: claims.session_id }), ...(synced.created && { created: true }) },
      req,
    });
    res.redirect(303, frontend(flow.next));
  } catch (err) {
    console.error("[OrkaAuth] sign-in failed while saving the user:", err);
    res.redirect(303, frontend(FAILED_PATH));
  }
});

const SIGNOUT_INCOMPLETE = {
  error:
    "You're signed out of OrkaVault, but OrkaAuth couldn't be reached to end your other sessions. Sign out in the OrkaAuth portal too.",
  code: "orkaauth_signout_incomplete",
};

/**
 * Sign out (owner decision 2026-12-08): ends EVERY OrkaAuth session of the
 * person (portal and all apps) through OrkaAuth's POST <admin API>/session/end,
 * then deletes OrkaVault's cookies. Deleting the cookies alone left the portal
 * session alive, so "Sign in" walked straight back in without a password
 * (single sign-on). Also used by POST /api/auth/logout while the flag is on.
 */
export async function orkaAuthSignOut(req: Request, res: Response): Promise<void> {
  const session = await resolveOrkaAuthSession(req, res).catch(() => null);
  // Already ended at OrkaAuth (401/403) = nothing left to end there.
  let endedEverywhere = !session || session.ok ? true : session.status !== 503;
  if (session?.ok) endedEverywhere = await endOrkaAuthSessions(session.accessToken);

  clearSession(res);
  clearCsrfCookie(res);
  if (session?.ok) {
    await writeAuditSafe({
      action: "ORKAAUTH_SIGNOUT",
      userId: await knownUserId(session.claims.sub),
      metadata: { ...(session.claims.session_id && { sessionId: session.claims.session_id }), everywhere: endedEverywhere },
      req,
    });
  }
  if (!endedEverywhere) {
    res.status(502).json(SIGNOUT_INCOMPLETE);
    return;
  }
  res.json({ message: "Signed out of OrkaVault and OrkaAuth." });
}

// POST /logout — the frontend shows its signed-out page; never redirect to
// the home URL, which would sign the user straight back in.
router.post("/logout", (req: Request, res: Response) => {
  orkaAuthSignOut(req, res).catch((err) => {
    console.error("[OrkaAuth] sign-out failed:", err);
    clearSession(res);
    clearCsrfCookie(res);
    res.status(502).json(SIGNOUT_INCOMPLETE);
  });
});

// GET /stepup?next= — remember `next`, send the user to the portal for a
// fresh TOTP. The portal returns to the home URL; the frontend sees
// `stepUpPending` in GET /api/auth/mode and starts /login, which picks
// `next` up from the cookie (GUIDE §8).
router.get("/stepup", orkaAuthSignInLimiter, (req: Request, res: Response) => {
  const config = orkaAuthConfig();
  res.cookie(cookieNames().stepUp, safeNext(req.query.next), cookieOptions(FLOW_COOKIE_MAX_AGE_MS));
  res.redirect(303, `${config.portalUrl}/stepup?${new URLSearchParams({ return_to: `${config.frontendUrl}/` })}`);
});

export default router;
