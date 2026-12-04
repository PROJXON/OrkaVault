/**
 * Sign-in blocks (services/authThrottle.ts), ADMIN only.
 * Mounted at /api/auth-blocks.
 *
 * GET    /             active blocks + IPs with recent failures
 * DELETE /:scope/:key  lift a block (scope IP | MFA_USER); also resets the
 *                      IP's escalation ladder. Writes AUTH_BLOCK_CLEARED.
 */
import { Router, Response } from "express";
import { prisma } from "../lib/prismaClient";
import { requireAuth, requireRole, AuthenticatedRequest } from "../middleware/auth";
import { asString } from "../utils/reqValue";
import { writeAudit } from "../services/audit";

const router = Router();
router.use(requireAuth);
router.use(requireRole("ADMIN"));

const SCOPES = new Set(["IP", "MFA_USER"]);

// GET /api/auth-blocks
router.get("/", async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const now = new Date();
    const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const rows = await prisma.authThrottle.findMany({
      where: { OR: [{ lockedUntil: { gt: now } }, { lastFailureAt: { gt: since } }] },
      orderBy: { lastFailureAt: "desc" },
      take: 200,
    });
    // Account lockouts are keyed by user id; show who it is.
    const userIds = rows.filter((r) => r.scope === "MFA_USER").map((r) => r.key);
    const users = userIds.length
      ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } })
      : [];
    const byId = new Map(users.map((u) => [u.id, u]));
    res.json(
      rows.map((r) => ({
        scope: r.scope,
        key: r.key,
        label: r.scope === "IP" ? r.key : byId.get(r.key)?.email ?? "Deleted user",
        name: r.scope === "MFA_USER" ? byId.get(r.key)?.name ?? null : null,
        blocked: !!r.lockedUntil && r.lockedUntil > now,
        lockedUntil: r.lockedUntil,
        strikes: r.strikes,
        failures: r.failures,
        lastFailureAt: r.lastFailureAt,
        lastReason: r.lastReason,
      })),
    );
  } catch (error) {
    console.error("[AuthBlocks] list failed:", error);
    res.status(500).json({ error: "Failed to load sign-in blocks." });
  }
});

// DELETE /api/auth-blocks/:scope/:key
router.delete("/:scope/:key", async (req: AuthenticatedRequest, res: Response) => {
  const scope = asString(req.params.scope);
  const key = asString(req.params.key);
  if (!scope || !SCOPES.has(scope) || !key) {
    res.status(400).json({ error: "Unknown block." });
    return;
  }
  try {
    await prisma.$transaction(async (tx) => {
      const row = await tx.authThrottle.findUnique({ where: { scope_key: { scope, key } } });
      if (!row) return;
      await tx.authThrottle.delete({ where: { scope_key: { scope, key } } });
      await writeAudit(
        {
          action: "AUTH_BLOCK_CLEARED",
          userId: req.user!.id,
          actorEmail: req.user!.email,
          metadata: {
            scope,
            ...(scope === "IP" ? { ip: key } : { targetUserId: key }),
            from: row.lockedUntil?.toISOString() ?? null,
          },
          req,
        },
        tx,
      );
    });
    res.json({ message: "Block lifted." });
  } catch (error) {
    console.error("[AuthBlocks] clear failed:", error);
    res.status(500).json({ error: "Failed to lift the block." });
  }
});

export default router;
