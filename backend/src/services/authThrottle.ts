/**
 * Failed-attempt tracking and lockouts, stored in Postgres (AuthThrottle,
 * UsedTotpCode) so a restart or redeploy doesn't wipe them.
 *
 * IP blocks (OWASP A07, credential stuffing / code guessing):
 *   Every failed authentication audit row written through writeAuditSafe()
 *   (LOGIN_FAILED, MFA_*_FAILED, *_STEPUP_FAILED, PASSWORD_CHANGE_FAILED,
 *   ADMIN_SETUP_FAILED) counts against the client IP, except reasons that a
 *   real user hits by normal use (see IGNORED_REASONS). IP_THRESHOLD
 *   failures within IP_WINDOW_MS block that IP from the auth endpoints
 *   (ipBlockGuard) for the next step of IP_LADDER_MS: 10 min, 30 min, 1 h,
 *   then 24 h for every further offence. The ladder resets once an IP has
 *   gone STRIKE_RESET_MS without a new block. Each block writes an
 *   AUTH_IP_BLOCKED audit row (with the IP) and notifies admins; admins can
 *   lift it in Settings (routes/authBlocks.ts).
 *
 * Per-account MFA lockout: wrong TOTP codes for one account, from any IP.
 *   USER_THRESHOLD within USER_WINDOW_MS locks that account's code checks
 *   for USER_LOCK_MS. Fixed, not escalating, so an attacker who knows a
 *   password can't lock the real user out for days.
 */
import crypto from "crypto";
import type { Request, Response, NextFunction } from "express";
import { prisma, Prisma } from "../lib/prismaClient";
import { trustedClientIp } from "../utils/reqValue";
import { writeAuditSafe } from "./audit";
import { notifyAdmins } from "./notifications";

const MIN = 60 * 1000;

const IP_THRESHOLD = 10;
const IP_WINDOW_MS = 15 * MIN;
export const IP_LADDER_MS = [10 * MIN, 30 * MIN, 60 * MIN, 24 * 60 * MIN];
const STRIKE_RESET_MS = 24 * 60 * MIN;

const USER_THRESHOLD = 10;
const USER_WINDOW_MS = 15 * MIN;
const USER_LOCK_MS = 15 * MIN;

const REPLAY_MS = 90 * 1000;

export type ThrottleScope = "IP" | "MFA_USER";

// Failures a legitimate user produces without guessing anything. Counting
// them would let one office's normal traffic block its own shared IP
// (e.g. right after an admin forced MFA reset, every remembered browser
// tries its now-deleted device once).
// STEP_UP_REQUIRED (OrkaAuth sign-in, Phase 11b): no code was sent at all,
// the OrkaAuth TOTP check is just older than 5 minutes. Not a guess.
const IGNORED_REASONS = new Set([
  "INACTIVE",
  "SESSION_REVOKED",
  "DEVICE_NOT_REGISTERED",
  "DEVICE_DURING_RESET",
  "STEP_UP_REQUIRED",
]);

export const AUTH_FAILURE_ACTIONS = new Set([
  "LOGIN_FAILED",
  "ADMIN_SETUP_FAILED",
  "MFA_ENABLE_FAILED",
  "MFA_DISABLE_FAILED",
  "MFA_RESET_STEPUP_FAILED",
  "API_KEY_STEPUP_FAILED",
  "PASSWORD_CHANGE_FAILED",
]);

export function countsAsIpFailure(action: string, metadata?: Record<string, unknown>): boolean {
  if (!AUTH_FAILURE_ACTIONS.has(action)) return false;
  const reason = metadata?.reason;
  return !(typeof reason === "string" && IGNORED_REASONS.has(reason));
}

const ladderStep = (strike: number) => IP_LADDER_MS[Math.min(strike, IP_LADDER_MS.length) - 1];

/**
 * Adds one failure to (scope, key). Returns the new lock end if this
 * failure triggered a lockout, else null. Never throws.
 */
async function addFailure(scope: ThrottleScope, key: string, reason: string | null): Promise<Date | null> {
  const now = new Date();
  const window = scope === "IP" ? IP_WINDOW_MS : USER_WINDOW_MS;
  const threshold = scope === "IP" ? IP_THRESHOLD : USER_THRESHOLD;
  try {
    return await prisma.$transaction(
      async (tx) => {
        const row = await tx.authThrottle.findUnique({ where: { scope_key: { scope, key } } });
        const windowOpen = row && now.getTime() - row.windowStartedAt.getTime() < window;
        const failures = windowOpen ? row!.failures + 1 : 1;
        const stillLocked = !!row?.lockedUntil && row.lockedUntil > now;

        let lockedUntil = row?.lockedUntil ?? null;
        let strikes = row?.strikes ?? 0;
        let newLock: Date | null = null;
        if (failures >= threshold && !stillLocked) {
          if (scope === "IP") {
            // Ladder restarts after a clean day since the last block ended.
            if (row?.lockedUntil && now.getTime() - row.lockedUntil.getTime() > STRIKE_RESET_MS) strikes = 0;
            strikes += 1;
            newLock = new Date(now.getTime() + ladderStep(strikes));
          } else {
            strikes += 1;
            newLock = new Date(now.getTime() + USER_LOCK_MS);
          }
          lockedUntil = newLock;
        }

        const data = {
          failures: newLock ? 0 : failures,
          windowStartedAt: windowOpen && !newLock ? row!.windowStartedAt : now,
          lockedUntil,
          strikes,
          lastFailureAt: now,
          lastReason: reason ? reason.slice(0, 64) : null,
        };
        await tx.authThrottle.upsert({
          where: { scope_key: { scope, key } },
          create: { scope, key, ...data },
          update: data,
        });
        return newLock;
      },
      // Serializable: concurrent failures from one attacker must not be lost.
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error) {
    // A serialization conflict means another failure for the same key was
    // counted at the same moment; losing this one is acceptable.
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034")) {
      console.error(`[AuthThrottle] Failed to record ${scope} failure:`, error);
    }
    return null;
  }
}

/** Active lock end for (scope, key), or null. */
export async function lockedUntil(scope: ThrottleScope, key: string): Promise<Date | null> {
  const row = await prisma.authThrottle.findUnique({
    where: { scope_key: { scope, key } },
    select: { lockedUntil: true },
  });
  return row?.lockedUntil && row.lockedUntil > new Date() ? row.lockedUntil : null;
}

// ─── IP ─────────────────────────────────────────────────────────────────

/**
 * Called by writeAuditSafe() for every failed-authentication row. Blocks the
 * IP when it crosses the threshold; writes AUTH_IP_BLOCKED and notifies
 * admins.
 */
export async function recordIpFailure(ip: string | null, reason: string | null): Promise<void> {
  if (!ip) return;
  const until = await addFailure("IP", ip, reason);
  if (!until) return;
  const row = await prisma.authThrottle
    .findUnique({ where: { scope_key: { scope: "IP", key: ip } }, select: { strikes: true } })
    .catch(() => null);
  const minutes = Math.round((until.getTime() - Date.now()) / MIN);
  await writeAuditSafe({
    action: "AUTH_IP_BLOCKED",
    ipAddress: ip,
    metadata: { ip, minutes, strike: row?.strikes ?? null, lastReason: reason },
  });
  await notifyAdmins(
    "Sign-in blocked for an IP address",
    `${ip} made ${IP_THRESHOLD} failed sign-in or MFA attempts in 15 minutes and is blocked for ${minutes} minutes. You can lift the block in Settings → Policies.`,
    "AUTH_IP_BLOCKED",
  ).catch((error) => console.error("[AuthThrottle] Admin notification failed:", error));
}

function retryText(until: Date): string {
  const mins = Math.max(1, Math.ceil((until.getTime() - Date.now()) / MIN));
  return mins >= 60 ? `${Math.ceil(mins / 60)} hour${mins > 60 ? "s" : ""}` : `${mins} minute${mins === 1 ? "" : "s"}`;
}

/**
 * Express middleware for the auth endpoints: a blocked IP gets 429 with
 * Retry-After before the handler runs. If the lookup fails the request
 * goes through (the other limiters still apply).
 */
export async function ipBlockGuard(req: Request, res: Response, next: NextFunction): Promise<void> {
  const ip = trustedClientIp(req);
  if (!ip) return next();
  let until: Date | null = null;
  try {
    until = await lockedUntil("IP", ip);
  } catch (error) {
    console.error("[AuthThrottle] IP block lookup failed:", error);
  }
  if (!until) return next();
  res.setHeader("Retry-After", String(Math.ceil((until.getTime() - Date.now()) / 1000)));
  res.status(429).json({
    error: `Too many failed attempts from your network. Try again in ${retryText(until)}.`,
    ipBlocked: true,
  });
}

// ─── Per-account MFA ────────────────────────────────────────────────────

export async function recordMfaUserFailure(userId: string): Promise<void> {
  await addFailure("MFA_USER", userId, "BAD_CODE");
}

export async function clearMfaUserFailures(userId: string): Promise<void> {
  await prisma.authThrottle
    .updateMany({ where: { scope: "MFA_USER", key: userId, lockedUntil: null }, data: { failures: 0 } })
    .catch(() => {});
}

// ─── TOTP replay ────────────────────────────────────────────────────────

/**
 * Marks (userId, code) as used. Returns false if it was already used within
 * REPLAY_MS. The primary key makes this atomic across concurrent requests.
 */
export async function claimTotpCode(userId: string, code: string): Promise<boolean> {
  const codeHash = crypto.createHash("sha256").update(`${userId}:${code}`).digest("hex");
  const now = new Date();
  // Expired claim for the same code (next time it comes round): drop it first.
  await prisma.usedTotpCode.deleteMany({ where: { userId, codeHash, expiresAt: { lte: now } } });
  try {
    await prisma.usedTotpCode.create({
      data: { userId, codeHash, expiresAt: new Date(now.getTime() + REPLAY_MS) },
    });
    return true;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
    throw error;
  }
}

/** Housekeeping (hourly cron): expired replay rows and stale counters. */
export async function sweepAuthThrottle(): Promise<void> {
  const now = new Date();
  await prisma.usedTotpCode.deleteMany({ where: { expiresAt: { lte: now } } });
  // Keep IP rows for a while after their last block so the ladder works;
  // drop rows with no lock and no failures for over a week.
  await prisma.authThrottle.deleteMany({
    where: {
      lastFailureAt: { lt: new Date(now.getTime() - 7 * STRIKE_RESET_MS) },
      OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
    },
  });
}
