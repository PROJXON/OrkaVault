/**
 * Grants, Notifications, Audit, Health Routes
 */
import { Router, Request, Response } from "express";
import { prisma } from "../lib/prismaClient";
import {
  requireAuth,
  requireRole,
  isAccountInManagerScope,
  verifyAccessToken,
  isTokenRevoked,
  hasCurrentMfa,
  JwtPayload,
  AuthenticatedRequest,
} from "../middleware/auth";
import { scorePassword } from "../services/health";
import { entryTypeRules } from "../services/entryTypes";
import { fetchSecret } from "../services/secretManager";
import { addClient, removeClient } from "../services/sseHub";
import { hasPendingAcceptances } from "../services/legalAcceptance";
import { asString } from "../utils/reqValue";
import { cspReportLimiter } from "../middleware/rateLimit";
import { writeAudit } from "../services/audit";
import { isWorkspaceMonitoringConfigured } from "../services/googleWorkspace";
import { EXTERNAL_API_ENABLED } from "../services/apiKeys";
import { ORKAAUTH_ENABLED } from "../config/orkaauth";
import { resolveOrkaAuthSession, sessionAlive } from "../services/orkaauthSession";

const router = Router();

// ─── GRANTS ────────────────────────────────────────────────────────────

// GET /api/grants/me — list my active grants
router.get(
  "/grants/me",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const grants = await prisma.accessGrant.findMany({
      where: { userId: req.user!.id, active: true },
      include: {
        account: {
          select: { id: true, name: true, username: true, platformType: true },
        },
      },
      orderBy: { grantedAt: "desc" },
    });
    res.json(grants);
  },
);

// PATCH /api/grants/:id — update grant access type [ADMIN]
router.patch(
  "/grants/:id",
  requireAuth,
  requireRole("ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    const { accessType } = req.body;
    const validTypes = ["VIEW_90S", "TEMP_24H", "ONGOING"];
    if (!validTypes.includes(accessType)) {
      res.status(400).json({ error: "accessType must be VIEW_90S, TEMP_24H, or ONGOING." });
      return;
    }

    const grant = await prisma.accessGrant.findUnique({
      where: { id: asString(req.params.id) },
    });
    if (!grant || !grant.active) {
      res.status(404).json({ error: "Active grant not found." });
      return;
    }

    // ALWAYS set expiresAt to null when changing access type so the timer resets
    // and only starts counting down when the user clicks the eye button!
    let expiresAt: Date | null = null;

    const updated = await prisma.accessGrant.update({
      where: { id: asString(req.params.id) },
      data: { accessType, expiresAt },
    });

    await writeAudit({
      action: "GRANT_UPDATED",
      userId: req.user!.id,
      actorEmail: req.user!.email,
      accountId: grant.accountId,
      metadata: { accessType },
      req,
    });

    res.json({ message: "Grant updated.", grant: updated });
  },
);

// DELETE /api/grants/:id — revoke grant [ADMIN / grant owner]
router.delete(
  "/grants/:id",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const grant = await prisma.accessGrant.findUnique({
      where: { id: asString(req.params.id) },
    });
    if (!grant) {
      res.status(404).json({ error: "Grant not found." });
      return;
    }

    if (req.user!.role !== "ADMIN" && grant.grantedBy !== req.user!.id) {
      res
        .status(403)
        .json({ error: "Only admins or the grant issuer can revoke." });
      return;
    }

    await prisma.accessGrant.update({
      where: { id: asString(req.params.id) },
      data: { active: false },
    });
    await writeAudit({
      action: "GRANT_REVOKED",
      userId: req.user!.id,
      actorEmail: req.user!.email,
      accountId: grant.accountId,
      req,
    });
    res.json({ message: "Grant revoked." });
  },
);

// ─── NOTIFICATIONS ─────────────────────────────────────────────────────

// GET /api/notifications — get my notifications
router.get(
  "/notifications",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const notifications = await prisma.notification.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
    res.json(notifications);
  },
);

// GET /api/notifications/stream — live SSE feed of this user's notifications
//
// Authenticated by the httpOnly accessToken cookie, which the frontend sends
// via `new EventSource(url, { withCredentials: true })`. Never a ?token=
// query param: URLs end up in logs and history. Verified by hand rather than
// with requireAuth, because requireAuth answers with a JSON 401 body and an
// EventSource expects a bare status; the checks are the same.
router.get(
  "/notifications/stream",
  async (req: Request, res: Response) => {
    if (ORKAAUTH_ENABLED) {
      // Same check requireAuth makes with OrkaAuth sign-in on (Phase 11b §4).
      const session = await resolveOrkaAuthSession(req, res).catch(() => null);
      if (!session || !session.ok) {
        res.status(session?.status ?? 401).end();
        return;
      }
      if (!session.user.active) {
        res.status(401).end();
        return;
      }
      if (await hasPendingAcceptances(session.user.id)) {
        res.status(403).end();
        return;
      }
      // A stream stays open for hours: re-confirm the OrkaAuth session every
      // 15 s and close it once the session has ended (or can't be
      // confirmed). The browser's reconnect then goes through the full
      // check above, which refreshes or refuses.
      const accessToken = session.accessToken;
      openStream(req, res, session.user.id, async () => (await sessionAlive(accessToken)) === "alive");
      return;
    }

    const token = req.cookies?.accessToken as string | undefined;
    if (!token) {
      res.status(401).end();
      return;
    }

    let decoded: JwtPayload;
    try {
      decoded = verifyAccessToken(token);
    } catch {
      res.status(401).end();
      return;
    }
    if ((decoded as JwtPayload & { purpose?: string }).purpose) {
      res.status(401).end();
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: decoded.userId } });
    if (!user || !user.active || isTokenRevoked(decoded as JwtPayload & { iat?: number }, user)) {
      res.status(401).end();
      return;
    }
    // Same gates requireAuth applies: pending policy acceptance, then MFA
    // setup (incl. an admin-forced re-enrollment).
    if (!hasCurrentMfa(user) || (await hasPendingAcceptances(user.id))) {
      res.status(403).end();
      return;
    }

    openStream(req, res, user.id);
  },
);

const STREAM_RECHECK_MS = 15000;

function openStream(req: Request, res: Response, userId: string, stillValid?: () => Promise<boolean>) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  res.write(": connected\n\n");

  addClient(userId, res);

  // Keep intermediary proxies/load balancers from timing out an idle
  // connection and silently dropping it.
  const heartbeat = setInterval(() => res.write(": ping\n\n"), 30000);

  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    if (recheck) clearInterval(recheck);
    removeClient(userId, res);
  };

  const recheck = stillValid
    ? setInterval(() => {
        stillValid()
          .catch(() => false)
          .then((valid) => {
            if (valid || closed) return;
            cleanup();
            res.end();
          });
      }, STREAM_RECHECK_MS)
    : null;

  req.on("close", cleanup);
}

// PATCH /api/notifications/read-all — mark all as read
// IMPORTANT: must be registered BEFORE /:id/read to avoid Express matching "read-all" as an :id
router.patch(
  "/notifications/read-all",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    await prisma.notification.updateMany({
      where: { userId: req.user!.id, read: false },
      data: { read: true },
    });
    res.json({ message: "All marked as read." });
  },
);

// PATCH /api/notifications/:id/read — mark one as read
router.patch(
  "/notifications/:id/read",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    await prisma.notification.update({
      where: { id: asString(req.params.id) },
      data: { read: true },
    });
    res.json({ message: "Marked as read." });
  },
);

// ─── AUDIT LOG ──────────────────────────────────────────────────────────

// GET /api/audit — get audit log with filters [ADMIN]
router.get(
  "/audit",
  requireAuth,
  requireRole("ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    const { action, userId, accountId, limit } = req.query;
    const where: any = {};
    if (action) where.action = action as string;
    if (userId) where.userId = userId as string;
    if (accountId) where.accountId = accountId as string;

    const logs = await prisma.auditLog.findMany({
      where,
      include: {
        user: { select: { id: true, name: true, email: true, department: true } },
        account: { select: { id: true, name: true } },
      },
      orderBy: { timestamp: "desc" },
      take: Math.min(parseInt(limit as string) || 100, 500),
    });
    res.json(logs);
  },
);

// ─── OS INTEGRATIONS STATUS ─────────────────────────────────────────────

// GET /api/integrations-status — which outside connections are live [ADMIN]
// Feeds the sidebar's "OS Integrations" row (Phase 7). Booleans only: never
// return webhook URLs, key paths or env values. Read-only, so no audit row.
// "warn" is reserved for later (e.g. the last Workspace sync failed).
router.get(
  "/integrations-status",
  requireAuth,
  requireRole("ADMIN"),
  async (_req: AuthenticatedRequest, res: Response) => {
    const hooks = await prisma.organizationPolicy.findMany({
      where: { name: { in: ["DISCORD_WEBHOOK_URL", "GCHAT_WEBHOOK_URL"] } },
      select: { name: true, enabled: true, value: true },
    });
    // Same rule webhookAlerts.sendChatAlert uses to decide a hook is live.
    const live = (name: string) =>
      hooks.some((h) => h.name === name && h.enabled && !!h.value) ? "ok" : "off";
    res.json({
      workspace: isWorkspaceMonitoringConfigured() ? "ok" : "off",
      discord: live("DISCORD_WEBHOOK_URL"),
      gchat: live("GCHAT_WEBHOOK_URL"),
      externalAuditApi: EXTERNAL_API_ENABLED ? "ok" : "off",
    });
  },
);

// ─── HEALTH ─────────────────────────────────────────────────────────────

// GET /api/health/scores — all accounts with health scores [ADMIN]
router.get(
  "/health/scores",
  requireAuth,
  requireRole("ADMIN"),
  async (_req: AuthenticatedRequest, res: Response) => {
    const accounts = await prisma.account.findMany({
      // Secure notes have no password to score (services/entryTypes.ts).
      where: { qaStatus: "APPROVED", entryType: "LOGIN" },
      select: {
        id: true,
        name: true,
        username: true,
        healthScore: true,
        healthLabel: true,
        nextRotationDue: true,
        lastUpdatedAt: true,
        createdAt: true,
      },
      orderBy: { healthScore: "asc" },
    });
    res.json(accounts);
  },
);

// POST /api/health/check/:id — re-score a password [MANAGER+]
router.post(
  "/health/check/:id",
  requireAuth,
  requireRole("MANAGER", "ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const account = await prisma.account.findUnique({
        where: { id: asString(req.params.id) },
      });
      if (!account) {
        res.status(404).json({ error: "Account not found." });
        return;
      }

      if (
        req.user!.role === "MANAGER" &&
        !isAccountInManagerScope(req.user, account.collectionId)
      ) {
        res.status(403).json({
          error: "This account is outside your assigned collections.",
        });
        return;
      }

      if (!entryTypeRules(account.entryType).scoresHealth) {
        res.status(400).json({ error: "Secure notes don't have a password to score." });
        return;
      }

      // "Sign in via Google Account" entries have no stored password
      // (secretRef "SSO_ONLY"): fetching it threw and the re-score 500'd.
      // They keep the neutral 100/STRONG they're created and edited with.
      if (account.isGoogleSSO || account.secretRef === "SSO_ONLY") {
        res.json({ id: account.id, name: account.name, healthScore: 100, healthLabel: "STRONG" });
        return;
      }

      const password = await fetchSecret(account.secretRef);
      const { score, label } = scorePassword(password);

      await prisma.account.update({
        where: { id: asString(req.params.id) },
        data: { healthScore: score, healthLabel: label },
      });

      res.json({
        id: account.id,
        name: account.name,
        healthScore: score,
        healthLabel: label,
      });
    } catch (error: any) {
      console.error("[HealthCheck Error]:", error);
      res.status(500).json({ error: error.message || "Failed to re-score password." });
    }
  },
);

// ─── CSP REPORTS ───────────────────────────────────────────────────────

// Truncates attacker-controllable report fields before they hit the logs.
const reportField = (v: unknown) => (typeof v === "string" ? v.slice(0, 300) : undefined);

// POST /api/csp-report — browser CSP violation reports (no auth; CSRF-exempt).
// Accepts the legacy report-uri shape ({ "csp-report": {...} }) and the
// Reporting API shape ([{ type: "csp-violation", body: {...} }]). Log only.
router.post("/csp-report", cspReportLimiter, (req: Request, res: Response) => {
  const raw = req.body;
  const reports: any[] = Array.isArray(raw)
    ? raw.filter((r) => r?.type === "csp-violation").map((r) => r.body)
    : [raw?.["csp-report"]];
  for (const r of reports.slice(0, 5)) {
    if (!r || typeof r !== "object") continue;
    console.warn("[CSP report]", {
      documentUri: reportField(r["document-uri"] ?? r.documentURL),
      directive: reportField(r["effective-directive"] ?? r["violated-directive"] ?? r.effectiveDirective),
      blockedUri: reportField(r["blocked-uri"] ?? r.blockedURL),
      source: reportField(r["source-file"] ?? r.sourceFile),
      line: typeof (r["line-number"] ?? r.lineNumber) === "number" ? r["line-number"] ?? r.lineNumber : undefined,
      disposition: reportField(r.disposition),
    });
  }
  res.status(204).end();
});

export default router;
