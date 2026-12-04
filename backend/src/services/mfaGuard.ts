/**
 * MFA code guard: every user-facing TOTP check (sign-in, enable, disable,
 * admin step-ups) goes through checkTotp() so each gets the same protections:
 *
 * - Per-account lockout (OWASP A07): 10 wrong codes in 15 minutes lock that
 *   account's code checks for 15 minutes, whatever the IP. Stored in
 *   Postgres (services/authThrottle.ts), so a restart doesn't reset it.
 * - Replay protection: a code that passed once is refused for 90 s, even
 *   though TOTP would still accept it in its window (UsedTotpCode table).
 * - The stored secret is encrypted at rest; this is where it's decrypted
 *   (services/mfaCrypto.ts), only for the length of the check.
 *
 * IP blocking is separate: the failure audit row the caller writes counts
 * against the IP (writeAuditSafe → authThrottle.recordIpFailure).
 */
import { verifySync } from "otplib";
import { decryptMfaSecret } from "./mfaCrypto";
import { claimTotpCode, clearMfaUserFailures, lockedUntil, recordMfaUserFailure } from "./authThrottle";

export type TotpResult = "ok" | "bad" | "replay" | "locked";

export async function isMfaLocked(userId: string): Promise<boolean> {
  return !!(await lockedUntil("MFA_USER", userId));
}

/**
 * Checks a 6-digit code for `userId` against `storedSecret` (the encrypted
 * value from User.mfaSecret or User.mfaPendingSecret). Throws only if the
 * database is unreachable or the stored secret can't be decrypted.
 */
export async function checkTotp(userId: string, rawCode: unknown, storedSecret: string): Promise<TotpResult> {
  if (await isMfaLocked(userId)) return "locked";

  const code = typeof rawCode === "string" || typeof rawCode === "number" ? String(rawCode).trim() : "";
  let valid = false;
  if (/^\d{6}$/.test(code)) {
    const secret = decryptMfaSecret(userId, storedSecret);
    try {
      valid = verifySync({ token: code, secret }).valid;
    } catch {
      valid = false;
    }
  }
  if (!valid) {
    await recordMfaUserFailure(userId);
    return "bad";
  }

  if (!(await claimTotpCode(userId, code))) return "replay";
  await clearMfaUserFailures(userId);
  return "ok";
}

export const TOTP_ERRORS: Record<Exclude<TotpResult, "ok">, string> = {
  bad: "Invalid verification code.",
  replay: "That code was already used. Wait for the next one.",
  locked: "Too many wrong codes. Wait 15 minutes and try again.",
};
