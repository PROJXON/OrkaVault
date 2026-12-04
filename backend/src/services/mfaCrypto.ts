/**
 * Encryption at rest for TOTP secrets (User.mfaSecret, User.mfaPendingSecret).
 * OWASP A02: a database dump or backup must not reveal anyone's second factor.
 *
 * - AES-256-GCM (authenticated: tampered ciphertext fails to decrypt).
 * - Key: MFA_ENCRYPTION_KEY, 32 random bytes as base64, from the host's env
 *   settings only (Render dashboard / local .env), never in Postgres. The
 *   server refuses to start without a valid key, like JWT_SECRET.
 * - Additional authenticated data = the user's id, so a ciphertext copied
 *   onto another user's row doesn't decrypt.
 * - Stored format: "v1:" + base64(iv[12] | tag[16] | ciphertext). The
 *   version prefix leaves room for key rotation later.
 *
 * Rows written before this existed hold the plain base32 secret.
 * encryptLegacyMfaSecrets() (run at startup) converts them; until it has,
 * decryptMfaSecret() still accepts a plain value so nobody is locked out.
 */
import crypto from "crypto";
import { prisma } from "../lib/prismaClient";

const PREFIX = "v1:";
const IV_BYTES = 12;
const TAG_BYTES = 16;

function loadKey(): Buffer {
  const raw = process.env.MFA_ENCRYPTION_KEY;
  const key = raw ? Buffer.from(raw.trim(), "base64") : Buffer.alloc(0);
  if (key.length !== 32) {
    throw new Error(
      "MFA_ENCRYPTION_KEY must be set to 32 random bytes encoded as base64 (44 characters). " +
        "See backend/.env.example. Refusing to start: MFA secrets would otherwise be stored unencrypted.",
    );
  }
  return key;
}

// Read once at import, so a missing key stops the server at startup.
const KEY = loadKey();

const aad = (userId: string) => Buffer.from(`orkavault-mfa:${userId}`, "utf8");

export function isEncryptedMfaSecret(value: string): boolean {
  return value.startsWith(PREFIX);
}

export function encryptMfaSecret(userId: string, plaintext: string): string {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", KEY, iv);
  cipher.setAAD(aad(userId));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64");
}

/** Throws if the value was tampered with, belongs to another user, or the key is wrong. */
export function decryptMfaSecret(userId: string, stored: string): string {
  if (!isEncryptedMfaSecret(stored)) return stored; // legacy plaintext, see header
  const buf = Buffer.from(stored.slice(PREFIX.length), "base64");
  if (buf.length <= IV_BYTES + TAG_BYTES) throw new Error("Malformed MFA secret.");
  const decipher = crypto.createDecipheriv("aes-256-gcm", KEY, buf.subarray(0, IV_BYTES));
  decipher.setAAD(aad(userId));
  decipher.setAuthTag(buf.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
  return Buffer.concat([decipher.update(buf.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString("utf8");
}

/**
 * One-time conversion of plaintext secrets written before encryption
 * existed. Idempotent: rows already prefixed are skipped, so it's a no-op
 * after the first successful run. Called at startup.
 */
export async function encryptLegacyMfaSecrets(): Promise<number> {
  const rows = await prisma.user.findMany({
    where: {
      OR: [
        { mfaSecret: { not: null }, NOT: { mfaSecret: { startsWith: PREFIX } } },
        { mfaPendingSecret: { not: null }, NOT: { mfaPendingSecret: { startsWith: PREFIX } } },
      ],
    },
    select: { id: true, mfaSecret: true, mfaPendingSecret: true },
  });
  for (const u of rows) {
    const data: { mfaSecret?: string; mfaPendingSecret?: string } = {};
    if (u.mfaSecret && !isEncryptedMfaSecret(u.mfaSecret)) data.mfaSecret = encryptMfaSecret(u.id, u.mfaSecret);
    if (u.mfaPendingSecret && !isEncryptedMfaSecret(u.mfaPendingSecret)) {
      data.mfaPendingSecret = encryptMfaSecret(u.id, u.mfaPendingSecret);
    }
    // Only overwrite if the row still holds the same plaintext (a concurrent
    // setup/enable may have replaced it meanwhile).
    await prisma.user.updateMany({
      where: { id: u.id, mfaSecret: u.mfaSecret, mfaPendingSecret: u.mfaPendingSecret },
      data,
    });
  }
  return rows.length;
}
