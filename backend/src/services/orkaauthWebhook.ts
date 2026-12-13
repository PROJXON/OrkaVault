/**
 * OrkaAuth webhook receiver (Phase 11b §6). Port of the reference app's
 * webhooks.js; the contract is GUIDE §7.
 *
 * Checks, in order: delivery id is a UUID, timestamp within 5 minutes,
 * HMAC-SHA256 over "<id>.<timestamp>.<raw body>" keyed with the whole
 * whsec_… secret (constant-time compare), body id = signed id. A delivery
 * id already processed answers 2xx and does nothing (replay store:
 * OrkaAuthWebhookDelivery, pruned after 7 days).
 *
 * Every event ends the user's sessions the way a forced sign-out does:
 * tokensValidAfter = now, so their access token is refused and the next
 * refresh either fails (OrkaAuth ended the session) or carries the new
 * groups (role.revoked). Open notification streams are closed too.
 */
import { createHmac, timingSafeEqual } from "crypto";
import type { Request } from "express";
import { prisma } from "../lib/prismaClient";
import { orkaAuthConfig } from "../config/orkaauth";
import { writeAudit, writeAuditSafe } from "./audit";
import { disconnectUser } from "./sseHub";

export const TOLERANCE_SECONDS = 300;
export const DELIVERY_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const EVENT_TYPES = ["user.disabled", "user.signed_out_everywhere", "user.offboarded", "role.revoked"] as const;
type EventType = (typeof EVENT_TYPES)[number];
const isEventType = (t: unknown): t is EventType => typeof t === "string" && (EVENT_TYPES as readonly string[]).includes(t);

export type Verdict = "ok" | "id" | "timestamp" | "signature";

export function verifyWebhookSignature(args: {
  secret: string;
  id: string | undefined;
  timestamp: string | undefined;
  signature: string | undefined;
  body: Buffer;
  now?: number;
}): Verdict {
  const { secret, id, timestamp, signature, body } = args;
  const now = args.now ?? Date.now() / 1000;
  if (typeof id !== "string" || !UUID.test(id)) return "id";
  if (typeof timestamp !== "string" || !/^\d{1,12}$/.test(timestamp)) return "timestamp";
  if (Math.abs(now - Number(timestamp)) > TOLERANCE_SECONDS) return "timestamp";
  const given = /^v1=([0-9a-f]{64})$/.exec(signature ?? "");
  if (!given) return "signature";
  const expected = createHmac("sha256", secret).update(`${id}.${timestamp}.`).update(body).digest();
  if (!timingSafeEqual(Buffer.from(given[1], "hex"), expected)) return "signature";
  return "ok";
}

// Rejections come from an unauthenticated endpoint: cap the audit rows so a
// flood can't bury the log (same idea as EXTERNAL_API_AUTH_FAILED).
const REJECT_AUDIT_CAP = 100;
let rejectWindow = { start: 0, count: 0 };

async function auditRejected(req: Request, reason: string) {
  const now = Date.now();
  if (now - rejectWindow.start > 60 * 60 * 1000) rejectWindow = { start: now, count: 0 };
  console.error(JSON.stringify({ event: "orkaauth.webhook.rejected", reason }));
  if (rejectWindow.count >= REJECT_AUDIT_CAP) return;
  rejectWindow.count += 1;
  await writeAuditSafe({ action: "ORKAAUTH_WEBHOOK_REJECTED", metadata: { reason }, req });
}

export interface WebhookReply {
  status: number;
  body: Record<string, unknown>;
}

const isUniqueViolation = (error: unknown) =>
  typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002";

/** Handles one delivery. The caller sends `status` / `body` as JSON. */
export async function handleOrkaAuthWebhook(req: Request): Promise<WebhookReply> {
  const id = req.get("OrkaAuth-Webhook-Id");
  const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const verdict = verifyWebhookSignature({
    secret: orkaAuthConfig().webhookSecret,
    id,
    timestamp: req.get("OrkaAuth-Webhook-Timestamp"),
    signature: req.get("OrkaAuth-Webhook-Signature"),
    body,
  });
  if (verdict !== "ok") {
    await auditRejected(req, verdict);
    return { status: 401, body: { error: "invalid_signature" } };
  }
  const deliveryId = id as string;

  if (await prisma.orkaAuthWebhookDelivery.findUnique({ where: { id: deliveryId }, select: { id: true } })) {
    return { status: 200, body: { duplicate: true } };
  }

  let event: { id?: unknown; type?: unknown; data?: { user_id?: unknown } };
  try {
    event = JSON.parse(body.toString("utf8"));
  } catch {
    await auditRejected(req, "body");
    return { status: 400, body: { error: "bad_body" } };
  }
  if (!event || event.id !== deliveryId) {
    await auditRejected(req, "body");
    return { status: 400, body: { error: "bad_body" } };
  }

  const type = typeof event.type === "string" ? event.type.slice(0, 64) : "unknown";
  const userId = event.data?.user_id;
  const applies = isEventType(type) && typeof userId === "string" && UUID.test(userId);

  let affectedUserId: string | null = null;
  try {
    // One transaction: the delivery row and its effects land together, so a
    // failure answers 500 and OrkaAuth's retry runs it again.
    affectedUserId = await prisma.$transaction(async (tx) => {
      await tx.orkaAuthWebhookDelivery.create({ data: { id: deliveryId, type } });
      if (!applies) return null;
      const user = await tx.user.findUnique({
        where: { id: userId as string },
        select: { id: true, email: true, tokensValidAfter: true },
      });
      if (!user) return null; // unknown sub: nothing to do

      // JWT iat has 1-second resolution: round UP so every token issued
      // before now is refused (same as the forced MFA reset). Never move a
      // later cutoff backwards.
      const now = new Date((Math.floor(Date.now() / 1000) + 1) * 1000);
      const cutoff = user.tokensValidAfter && user.tokensValidAfter > now ? user.tokensValidAfter : now;

      let grantsRevoked: number | undefined;
      if (type === "user.offboarded") {
        // Today's deactivation cleanup (DELETE /api/users/:id).
        await tx.user.update({
          where: { id: user.id },
          data: { tokensValidAfter: cutoff, active: false, revoked: true, discordUserId: null },
        });
        const grants = await tx.accessGrant.updateMany({
          where: { userId: user.id, active: true },
          data: { active: false },
        });
        grantsRevoked = grants.count;
      } else if (type === "user.disabled") {
        await tx.user.update({ where: { id: user.id }, data: { tokensValidAfter: cutoff, active: false } });
      } else {
        await tx.user.update({ where: { id: user.id }, data: { tokensValidAfter: cutoff } });
      }

      await writeAudit(
        {
          action: "ORKAAUTH_WEBHOOK_APPLIED",
          metadata: {
            type,
            deliveryId,
            targetUserId: user.id,
            targetEmail: user.email,
            ...(grantsRevoked !== undefined && { grantsRevoked }),
          },
          req,
        },
        tx,
      );
      return user.id;
    });
  } catch (error) {
    // A concurrent retry of the same delivery won the insert.
    if (isUniqueViolation(error)) return { status: 200, body: { duplicate: true } };
    throw error;
  }

  if (affectedUserId) disconnectUser(affectedUserId);
  console.log(JSON.stringify({ event: "orkaauth.webhook.received", type, id: deliveryId }));
  return { status: 200, body: { received: true } };
}

/** Daily: forget delivery ids older than 7 days (OrkaAuth retries for ~22 h). */
export async function pruneOrkaAuthWebhookDeliveries(): Promise<number> {
  const result = await prisma.orkaAuthWebhookDelivery.deleteMany({
    where: { receivedAt: { lt: new Date(Date.now() - DELIVERY_RETENTION_MS) } },
  });
  return result.count;
}
