/**
 * OrkaVault Backend — Main Entry Point
 */
import "dotenv/config";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import path from "path";
import { prisma } from "./lib/prismaClient";
import authRoutes from "./routes/auth";
import userRoutes from "./routes/users";
import accountRoutes from "./routes/accounts";
import requestRoutes from "./routes/requests";
import miscRoutes from "./routes/misc";
import directoryRoutes from "./routes/directory";
import profileRoutes from "./routes/profile";
import policiesRoutes from "./routes/policies";
import collectionsRoutes from "./routes/collections";
import departmentsRoutes, { seedDefaultDepartments } from "./routes/departments";
import workspaceActivityRoutes from "./routes/workspaceActivity";
import backupsRoutes from "./routes/backups";
import integrationsRoutes from "./routes/integrations";
import contentRoutes from "./routes/content";
import apiKeysRoutes from "./routes/apiKeys";
import externalAuditRoutes from "./routes/externalAudit";
import docsRoutes from "./routes/docs";
import homeRoutes from "./routes/home";
import authBlocksRoutes from "./routes/authBlocks";
import orkaauthRoutes from "./routes/orkaauth";
import { ORKAAUTH_ENABLED } from "./config/orkaauth";
import { pruneOrkaAuthWebhookDeliveries } from "./services/orkaauthWebhook";
import { encryptLegacyMfaSecrets } from "./services/mfaCrypto";
import { sweepAuthThrottle } from "./services/authThrottle";
import { checkApiKeyExpiry, EXTERNAL_API_ENABLED } from "./services/apiKeys";
import { seedContent } from "./services/content";
import { notifyAdmins } from "./services/notifications";
import { ingestWorkspaceActivity, syncConnectedApps, syncWorkspaceDevices, syncWorkspaceRecovery } from "./services/googleWorkspace";
import { runAuditRetentionSweep } from "./services/auditBackup";
import { expireStaleApprovals } from "./services/staleApprovals";
import { errorHandler } from "./middleware/errorHandler";
import { requireCsrf } from "./middleware/csrf";

const app = express();
const PORT = process.env.PORT || 5001;
// The API runs behind Render's proxy chain. Trust it so req.protocol /
// req.secure and req.ip resolve from X-Forwarded-For (Render puts the
// originating client first in that header). Audit rows go through
// clientIp() in utils/reqValue, which picks the first non-internal XFF
// entry so Render's 10.x hops don't end up in the log.
app.set("trust proxy", true);

// Security headers (NEW-FEAT §11.2). crossOriginResourcePolicy is relaxed
// to "cross-origin" because the frontend, on a different origin, loads
// avatar images from /uploads; helmet's default ("same-origin") would block
// them. Everything else is helmet's defaults.
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));

// Log Events
app.use((req, res, next) => {
  // The external audit API is called by a machine with a service key. Log
  // only its path: a misconfigured caller could put the key in the query
  // string, and it must never reach the logs.
  const url = req.path.startsWith("/api/external/") ? req.path : req.url;
  console.log(`${req.method} ${url}`);
  next();
});

app.use(
  cors({
    origin: process.env.FRONTEND_URL || "http://localhost:3000",
    credentials: true,
  }),
);
// Accounts routes carry base64 QR images in JSON bodies (single edits and
// PATCH /api/accounts/bulk-qr, which batches several at once) — the
// default 100kb express.json() limit is too small for that and would
// reject legitimate saves before they reach the route. Scoped to this
// path only; every other route keeps the default limit.
app.use("/api/accounts", express.json({ limit: "10mb" }));
// Policy drafts may be up to 100 KB of Markdown (services/content.ts caps
// the text itself); JSON escaping pushes that past the 100kb default.
app.use("/api/content", express.json({ limit: "512kb" }));
// Discord interaction signature verification (verifyDiscordSignature) needs
// the exact raw bytes Discord signed — must be scoped ahead of the global
// express.json() below, same pattern as the /api/accounts override above.
app.use("/api/integrations/discord/interactions", express.raw({ type: "application/json" }));
// OrkaAuth webhook (Phase 11b): the HMAC covers the raw bytes, so the same
// pattern. Only with the flag on: with it off nothing changes.
if (ORKAAUTH_ENABLED) {
  app.use("/api/integrations/orkaauth/webhook", express.raw({ type: "application/json", limit: "64kb" }));
}
// Browser CSP violation reports (POST /api/csp-report) arrive as
// application/csp-report, which express.json() ignores by default. Small
// limit: a report is a few hundred bytes and this endpoint is unauthenticated.
app.use(
  "/api/csp-report",
  express.json({ type: ["application/csp-report", "application/json", "application/reports+json"], limit: "8kb" }),
);
app.use(express.json());
app.use(cookieParser());
// Every unsafe-method request must carry a matching X-CSRF-Token (see
// middleware/csrf.ts for why, and for the exempt webhook paths).
app.use(requireCsrf);

// ─── Serve uploaded avatars as static files ────────────────────────────
app.use("/uploads", express.static(path.join(process.cwd(), "uploads")));

// ─── Mount Routes ──────────────────────────────────────────────────────
// OrkaAuth sign-in (Phase 11b), ahead of /api/auth so its /login etc. are
// reached. Not mounted with the flag off: those paths don't exist then.
if (ORKAAUTH_ENABLED) {
  app.use("/api/auth/orkaauth", orkaauthRoutes);
}
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/accounts", accountRoutes);
app.use("/api/requests", requestRoutes);
app.use("/api/directory", directoryRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/policies", policiesRoutes);
app.use("/api/collections", collectionsRoutes);
app.use("/api/departments", departmentsRoutes);
app.use("/api/workspace-activity", workspaceActivityRoutes);
app.use("/api/backups", backupsRoutes);
app.use("/api/integrations", integrationsRoutes);
app.use("/api/content", contentRoutes);
app.use("/api/api-keys", apiKeysRoutes);
app.use("/api/docs", docsRoutes);
app.use("/api/home", homeRoutes);
app.use("/api/auth-blocks", authBlocksRoutes);
// Service-key API for OrkaSecurity (Phase 4c). After requireCsrf (so non-GET
// methods are already 403) and before the /api catch-all router.
app.use("/api/external/v1/audit", externalAuditRoutes);
app.use("/api", miscRoutes);

// Error Handler must be the last middleware
app.use(errorHandler);

// ─── Cron Jobs (run on startup, then on interval) ──────────────────────

/** Offboarding alert: flag users with endDate within 30 days */
async function checkOffboarding() {
  if (ORKAAUTH_ENABLED) return;
  try {
    const now = new Date();
    const thirtyDaysFromNow = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const users = await prisma.user.findMany({
      where: {
        active: true,
        endDate: { not: null, lte: thirtyDaysFromNow },
      },
    });
    for (const user of users) {
      if ((user.endDate as Date) <= now) {
        // Auto-revoke
        await prisma.$transaction([
          prisma.user.update({
            where: { id: user.id },
            data: { active: false, revoked: true, discordUserId: null },
          }),
          prisma.accessGrant.updateMany({
            where: { userId: user.id, active: true },
            data: { active: false },
          }),
        ]);
        notifyAdmins(
          "Offboarding Executed",
          `${user.name} (${user.email}) has reached their end date and was automatically deactivated.`,
          "OFFBOARDING_ALERT",
        );
      } else {
        const daysLeft = Math.ceil(
          ((user.endDate as Date).getTime() - Date.now()) / (24 * 60 * 60 * 1000),
        );
        notifyAdmins(
          "Offboarding Alert",
          `${user.name} (${user.email}) has an end date in ${daysLeft} days.`,
          "OFFBOARDING_ALERT",
        );
      }
    }
    if (users.length > 0)
      console.log(`[Cron] Offboarding alerts sent for ${users.length} users.`);
  } catch (error) {
    console.error("[Cron] Offboarding check failed:", error);
  }
}

/** Rotation due checker */
async function checkRotationDue() {
  try {
    const now = new Date();
    const schedules = await prisma.rotationSchedule.findMany({
      where: {
        nextDue: { lte: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) },
      },
      include: { account: true },
    });
    for (const schedule of schedules) {
      if (schedule.nextDue <= now) {
        notifyAdmins(
          "Password Rotation Overdue",
          `"${schedule.account.name}" is overdue for password rotation.`,
          "ROTATION_DUE",
        );
      } else {
        notifyAdmins(
          "Password Rotation Due Soon",
          `"${schedule.account.name}" rotation is due within ${schedule.alertDaysBefore} days.`,
          "ROTATION_DUE",
        );
      }
    }
  } catch (error) {
    console.error("[Cron] Rotation check failed:", error);
  }
}

/** Audit log retention: backs old rows up to CSV and purges them from Postgres. No-op until configured. */
async function checkAuditRetention() {
  try {
    const result = await runAuditRetentionSweep("cron");
    if (!result.skipped && result.backedUp > 0) {
      console.log(`[Cron] Audit retention: backed up ${result.backedUp} row(s) to ${result.file}.`);
    }
  } catch (error) {
    console.error("[Cron] Audit retention sweep failed:", error);
  }
}

// ─── Start Server ──────────────────────────────────────────────────────
app.listen(PORT, async () => {
  console.log(`🚀 OrkaVault API running on http://localhost:${PORT}`);
  console.log(`[ExternalAudit] external audit API is ${EXTERNAL_API_ENABLED ? "ENABLED" : "disabled"}.`);
  if (ORKAAUTH_ENABLED) {
    console.log("[OrkaAuth] sign-in through OrkaAuth is ENABLED; the local sign-in routes are off.");
    // Daily: forget processed webhook delivery ids older than 7 days.
    const prune = () =>
      pruneOrkaAuthWebhookDeliveries().catch((error) =>
        console.error("[Cron] OrkaAuth webhook delivery prune failed:", error),
      );
    await prune();
    setInterval(prune, 24 * 60 * 60 * 1000);
  }

  // One-time (no-op after the first successful run) — see seedDefaultDepartments jsdoc
  await seedDefaultDepartments().catch((error) =>
    console.error("[Startup] Department seeding failed:", error),
  );
  // Idempotent: seeds v1 of any policy/banner with no version yet, and
  // backfills Phase 4 acceptances (see services/content.ts).
  await seedContent().catch((error) =>
    console.error("[Startup] Content seeding failed:", error),
  );
  // Idempotent: encrypts MFA secrets stored before encryption at rest
  // existed (no-op once none are left). See services/mfaCrypto.ts.
  await encryptLegacyMfaSecrets()
    .then((n) => n > 0 && console.log(`[Startup] Encrypted ${n} legacy MFA secret row(s).`))
    .catch((error) => console.error("[Startup] MFA secret encryption failed:", error));
  // Hourly: expired TOTP replay rows and stale failure counters.
  setInterval(
    () => sweepAuthThrottle().catch((error) => console.error("[Cron] Auth throttle sweep failed:", error)),
    60 * 60 * 1000,
  );

  // Run cron checks on startup
  await checkOffboarding();
  await checkRotationDue();
  await checkAuditRetention();
  await checkApiKeyExpiry();
  await ingestWorkspaceActivity();
  await syncConnectedApps();
  await syncWorkspaceDevices();
  await syncWorkspaceRecovery();
  await expireStaleApprovals().catch((error) =>
    console.error("[Cron] Stale approval sweep failed:", error),
  );

  // Run daily (every 24 hours)
  setInterval(checkOffboarding, 24 * 60 * 60 * 1000);
  setInterval(checkRotationDue, 24 * 60 * 60 * 1000);
  setInterval(checkAuditRetention, 24 * 60 * 60 * 1000);
  setInterval(checkApiKeyExpiry, 24 * 60 * 60 * 1000);
  // Workspace activity: 30 min, not 24h — see docs/google-workspace-admin-sdk-monitoring.md §1
  // on Google's own multi-hour ingestion lag (polling faster doesn't help, slower loses freshness).
  setInterval(ingestWorkspaceActivity, 30 * 60 * 1000);
  // Connected apps and devices are current-state snapshots, not security
  // event feeds — both change far less often, so a longer interval is enough.
  setInterval(syncConnectedApps, 6 * 60 * 60 * 1000);
  setInterval(syncWorkspaceDevices, 6 * 60 * 60 * 1000);
  setInterval(syncWorkspaceRecovery, 6 * 60 * 60 * 1000);
  // Hourly, not daily — the deadline it's enforcing is only 24h, so a
  // day-long check interval would let an expired approval sit visibly
  // "active" for up to a full extra day before being caught.
  setInterval(
    () => expireStaleApprovals().catch((error) => console.error("[Cron] Stale approval sweep failed:", error)),
    60 * 60 * 1000,
  );
});
