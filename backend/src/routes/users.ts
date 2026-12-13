/**
 * User Routes — List, Approve, Role Change, End Date, Deactivate, Notification Toggle
 */
import { Router, Response } from "express";
import { prisma } from "../lib/prismaClient";
import {
  requireAuth,
  requireRole,
  AuthenticatedRequest,
} from "../middleware/auth";
import { notifyUser } from "../services/notifications";
import { asString } from "../utils/reqValue";
import { writeAudit, writeAuditSafe, auditRows } from "../services/audit";
import { checkTotp, TOTP_ERRORS } from "../services/mfaGuard";
import { apiKeyStepUpLimiter } from "../middleware/rateLimit";
import { ipBlockGuard } from "../services/authThrottle";
import { ORKAAUTH_ENABLED, absentWhenOrkaAuth, orkaAuthConfig } from "../config/orkaauth";
import {
  CLEARANCE_LEVELS,
  OrkaAuthRoleError,
  setClearanceViaOrkaAuth,
  setInternationalViaOrkaAuth,
  setRoleViaOrkaAuth,
} from "../services/orkaauthRoles";
import { SignupError, approveSignup, countSignups, declineSignup, listSignups } from "../services/orkaauthSignups";

const router = Router();

// OrkaAuth sign-in on (Phase 11b §5): status is OrkaAuth's. Deactivation
// there ends every session and its webhook revokes grants here.
function refuseLocalDeactivation(res: Response) {
  res.status(409).json({
    error: "Accounts are disabled in the OrkaAuth portal. Disabling there signs the person out and revokes their grants here.",
    code: "orkaauth_managed",
    portalUrl: orkaAuthConfig().portalUrl,
  });
}

function sendRoleError(res: Response, error: unknown, label: string) {
  if (error instanceof OrkaAuthRoleError) {
    res.status(error.status).json({ error: error.message, ...(error.reason && { reason: error.reason }) });
    return;
  }
  console.error(`[Users] ${label} via OrkaAuth failed:`, error);
  res.status(500).json({ error: "The change could not be saved." });
}

// The acting admin, for writeAudit()/auditRows().
const actor = (req: AuthenticatedRequest) => ({
  userId: req.user!.id,
  actorEmail: req.user!.email,
  req,
});

// Never send credentials or MFA secrets to the browser, not even to admins.
// Every route here that returns a User row goes through this.
function safeUser<T extends Record<string, unknown>>(u: T) {
  const { passwordHash, mfaSecret, mfaPendingSecret, ...rest } = u;
  void passwordHash;
  void mfaSecret;
  void mfaPendingSecret;
  return rest;
}

// GET /api/users — list all users [ADMIN]
router.get(
  "/",
  requireAuth,
  requireRole("ADMIN"),
  async (_req: AuthenticatedRequest, res: Response) => {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      include: { managedCollections: true },
    });
    res.json(users.map((u) => safeUser(u)));
  },
);

// GET /api/users/pending-count — registrations awaiting approval (inactive and
// not revoked, same definition Users.jsx uses), for the sidebar badge [ADMIN]
router.get(
  "/pending-count",
  requireAuth,
  requireRole("ADMIN"),
  async (_req: AuthenticatedRequest, res: Response) => {
    if (ORKAAUTH_ENABLED) {
      // Sign-ups now wait in OrkaAuth (§7); 0 until the key is configured.
      try {
        res.json({ count: await countSignups() });
      } catch (error) {
        res.status(error instanceof SignupError ? error.status : 500).json({ error: "Failed to count pending sign-ups." });
      }
      return;
    }
    try {
      const count = await prisma.user.count({ where: { active: false, revoked: false } });
      res.json({ count });
    } catch {
      res.status(500).json({ error: "Failed to count pending users." });
    }
  },
);

// ─── Self-sign-up approvals through OrkaAuth (Phase 11b §7) ─────────────
// Registered only with the flag on: with it off these paths don't exist.
if (ORKAAUTH_ENABLED) {
  const sendSignupError = (res: Response, error: unknown) => {
    if (error instanceof SignupError) {
      res.status(error.status).json({ error: error.message, ...(error.code && { code: error.code }) });
      return;
    }
    console.error("[Signups]", error);
    res.status(500).json({ error: "Something went wrong with sign-up approvals." });
  };

  // GET /api/users/signups — pending self-sign-ups, oldest first [ADMIN]
  router.get("/signups", requireAuth, requireRole("ADMIN"), async (_req: AuthenticatedRequest, res: Response) => {
    try {
      res.json(await listSignups());
    } catch (error) {
      sendSignupError(res, error);
    }
  });

  // POST /api/users/signups/:id/approve — grants no roles [ADMIN]
  router.post(
    "/signups/:id/approve",
    requireAuth,
    requireRole("ADMIN"),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const pending = await listSignups();
        const signup = pending.configured ? pending.items.find((s) => s.id === asString(req.params.id)) : undefined;
        const result = await approveSignup(asString(req.params.id), req.user!.id);
        // Safe: OrkaAuth already applied it, so a failed audit write must
        // not report the approval as failed.
        await writeAuditSafe({
          action: "SIGNUP_APPROVED",
          ...actor(req),
          metadata: { signupId: result.id, ...(signup && { targetEmail: signup.email }) },
        });
        res.json({ ...result, message: "Approved. Grant their OrkaVault role next." });
      } catch (error) {
        sendSignupError(res, error);
      }
    },
  );

  // POST /api/users/signups/:id/decline  { reason? } [ADMIN]
  router.post(
    "/signups/:id/decline",
    requireAuth,
    requireRole("ADMIN"),
    async (req: AuthenticatedRequest, res: Response) => {
      const rawReason = req.body?.reason;
      if (rawReason !== undefined && rawReason !== null && typeof rawReason !== "string") {
        res.status(400).json({ error: "reason must be text." });
        return;
      }
      const reason = (rawReason ?? "").trim().slice(0, 500) || undefined;
      try {
        const pending = await listSignups();
        const signup = pending.configured ? pending.items.find((s) => s.id === asString(req.params.id)) : undefined;
        const result = await declineSignup(asString(req.params.id), req.user!.id, reason);
        await writeAuditSafe({
          action: "SIGNUP_DECLINED",
          ...actor(req),
          metadata: { signupId: result.id, ...(signup && { targetEmail: signup.email }), ...(reason && { reason }) },
        });
        res.json({ ...result, message: "Sign-up declined." });
      } catch (error) {
        sendSignupError(res, error);
      }
    },
  );
}

// OrkaAuth sign-in on: MFA is OrkaAuth's, so the forced MFA reset and its
// status are absent (§5).
router.use("/mfa", absentWhenOrkaAuth);

// GET /api/users/mfa/reset-status — how many users still have to enroll a
// new MFA secret after a forced reset [ADMIN]
router.get(
  "/mfa/reset-status",
  requireAuth,
  requireRole("ADMIN"),
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const [pending, total] = await Promise.all([
        prisma.user.count({ where: { mfaResetRequired: true, active: true } }),
        prisma.user.count({ where: { active: true } }),
      ]);
      res.json({ pending, total });
    } catch {
      res.status(500).json({ error: "Failed to load the MFA reset status." });
    }
  },
);

// POST /api/users/mfa/force-reset — every user (the calling admin too) must
// enroll a new MFA secret [ADMIN]. In one transaction:
//  - flags every user that has MFA on (mfaResetRequired). They still sign in
//    with their current factor, so the account never drops to password-only;
//    after sign-in requireAuth allows nothing but MFA setup.
//  - signs everyone out (tokensValidAfter = now), so a session opened with a
//    leaked secret must pass a password check again.
//  - removes every remembered device, so none skip the TOTP challenge.
// Users without MFA yet are already held at setup; they only get signed out.
// Body: {mfaCode: string, reason?: string}. mfaCode is a fresh code from the
// admin's own authenticator (step-up, OWASP A07/ASVS 2.x): a hijacked admin
// session alone can't sign the whole company out. Wrong codes count toward
// the admin's MFA lockout (services/mfaGuard.ts) and the step-up limiter.
router.post(
  "/mfa/force-reset",
  ipBlockGuard,
  requireAuth,
  requireRole("ADMIN"),
  apiKeyStepUpLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    const rawReason = req.body?.reason;
    if (rawReason !== undefined && typeof rawReason !== "string") {
      res.status(400).json({ error: "reason must be text." });
      return;
    }
    const reason = (rawReason ?? "").trim().slice(0, 300) || undefined;

    try {
      const me = await prisma.user.findUnique({
        where: { id: req.user!.id },
        select: { mfaEnabled: true, mfaSecret: true },
      });
      const check =
        me?.mfaEnabled && me.mfaSecret ? await checkTotp(req.user!.id, req.body?.mfaCode, me.mfaSecret) : null;
      if (check !== "ok") {
        await writeAuditSafe({
          action: "MFA_RESET_STEPUP_FAILED",
          ...actor(req),
          metadata: {
            reason: check === null ? "MFA_NOT_ENABLED" : check === "replay" ? "REPLAY" : check === "locked" ? "LOCKED" : "BAD_CODE",
          },
        });
        res
          .status(check === "locked" ? 429 : 403)
          .json({ error: check === null ? "Your MFA isn't set up." : TOTP_ERRORS[check], code: "STEP_UP_FAILED" });
        return;
      }

      // JWT iat has 1-second resolution. Round the cutoff UP to the next
      // second so every token issued before this moment is rejected; a
      // sign-in later in this same second just has to sign in again.
      const cutoff = new Date((Math.floor(Date.now() / 1000) + 1) * 1000);
      const result = await prisma.$transaction(async (tx) => {
        const flagged = await tx.user.updateMany({
          where: { mfaEnabled: true },
          data: { mfaResetRequired: true, mfaPendingSecret: null },
        });
        await tx.user.updateMany({ data: { tokensValidAfter: cutoff } });
        const devices = await tx.mfaDevice.deleteMany({});
        await writeAudit(
          {
            action: "MFA_RESET_FORCED",
            ...actor(req),
            metadata: { usersFlagged: flagged.count, devicesRemoved: devices.count, ...(reason && { reason }) },
          },
          tx,
        );
        return { usersFlagged: flagged.count, devicesRemoved: devices.count };
      });
      res.json(result);
    } catch (error) {
      console.error("[MFA Force Reset]", error);
      res.status(500).json({ error: "Failed to require a new MFA enrollment." });
    }
  },
);

// PATCH /api/users/:id/approve — set active=true [ADMIN]
router.patch(
  "/:id/approve",
  requireAuth,
  requireRole("ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = await prisma.user.update({
        where: { id: asString(req.params.id) },
        data: { active: true, revoked: false },
      });
      await writeAudit({
        action: "USER_APPROVED",
        ...actor(req),
        metadata: { targetUserId: user.id, targetEmail: user.email },
      });
      // Notify the approved user
      notifyUser(
        user.id,
        "Welcome to OrkaVault!",
        "Your account has been activated. Welcome aboard — you now have access to the organization vault.",
        "REGISTRATION_APPROVED",
      );
      res.json({
        message: "User approved.",
        user: safeUser(user),
      });
    } catch {
      res.status(404).json({ error: "User not found." });
    }
  },
);

// PATCH /api/users/:id/decline — decline a user registration [ADMIN]
router.patch(
  "/:id/decline",
  requireAuth,
  requireRole("ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = await prisma.user.update({
        where: { id: asString(req.params.id) },
        data: { active: false, revoked: true, discordUserId: null },
      });
      await writeAudit({
        action: "USER_DECLINED",
        ...actor(req),
        metadata: { targetUserId: user.id, targetEmail: user.email },
      });
      res.json({
        message: "User registration declined.",
        user: safeUser(user),
      });
    } catch {
      res.status(404).json({ error: "User not found." });
    }
  },
);

// PATCH /api/users/:id/role — change role [ADMIN]
// BUG 9 DEFENSE: user cannot change their own role
router.patch(
  "/:id/role",
  requireAuth,
  requireRole("ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    if (req.user!.id === req.params.id) {
      res.status(403).json({ error: "You cannot change your own role." });
      return;
    }
    const { role } = req.body;
    if (role === "ADMIN") {
      res.status(403).json({ error: "Cannot assign ADMIN role. Only one admin is allowed." });
      return;
    }
    if (!["USER", "MANAGER"].includes(role)) {
      res.status(400).json({ error: "Invalid role." });
      return;
    }
    if (ORKAAUTH_ENABLED) {
      // Through OrkaAuth's admin API with this admin's token (§5). Admin
      // roles are portal-only, so an admin's role can't be changed here.
      try {
        const targetId = asString(req.params.id)!;
        const before = await prisma.user.findUnique({ where: { id: targetId }, select: { role: true, email: true } });
        if (!before) {
          res.status(404).json({ error: "User not found." });
          return;
        }
        if (before.role === "ADMIN") {
          res.status(403).json({ error: "Admin roles are managed in the OrkaAuth portal." });
          return;
        }
        await setRoleViaOrkaAuth(req, targetId, role);
        if (before.role !== role) {
          await writeAuditSafe({
            action: "USER_ROLE_CHANGED",
            ...actor(req),
            metadata: { targetUserId: targetId, targetEmail: before.email, from: before.role, to: role, via: "orkaauth" },
          });
        }
        const user = await prisma.user.findUnique({ where: { id: targetId } });
        res.json({ message: "Role updated.", user: user && safeUser(user) });
      } catch (error) {
        sendRoleError(res, error, "Role change");
      }
      return;
    }
    try {
      const before = await prisma.user.findUnique({
        where: { id: asString(req.params.id) },
        select: { role: true },
      });
      if (!before) {
        res.status(404).json({ error: "User not found." });
        return;
      }
      const user = await prisma.user.update({
        where: { id: asString(req.params.id) },
        data: { role },
      });
      if (before.role !== user.role) {
        await writeAudit({
          action: "USER_ROLE_CHANGED",
          ...actor(req),
          metadata: { targetUserId: user.id, targetEmail: user.email, from: before.role, to: user.role },
        });
      }
      res.json({
        message: "Role updated.",
        user: safeUser(user),
      });
    } catch {
      res.status(404).json({ error: "User not found." });
    }
  },
);

// PATCH /api/users/:id/enddate — set end date [ADMIN]
router.patch(
  "/:id/enddate",
  requireAuth,
  requireRole("ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    const { endDate } = req.body;
    try {
      const before = await prisma.user.findUnique({
        where: { id: asString(req.params.id) },
        select: { endDate: true },
      });
      if (!before) {
        res.status(404).json({ error: "User not found." });
        return;
      }
      const user = await prisma.user.update({
        where: { id: asString(req.params.id) },
        data: { endDate: endDate ? new Date(endDate) : null },
      });
      await writeAudit({
        action: "USER_END_DATE_CHANGED",
        ...actor(req),
        metadata: {
          targetUserId: user.id,
          from: before.endDate?.toISOString() ?? null,
          to: user.endDate?.toISOString() ?? null,
        },
      });
      res.json({
        message: "End date updated.",
        user: safeUser(user),
      });
    } catch {
      res.status(404).json({ error: "User not found." });
    }
  },
);

// DELETE /api/users/:id — deactivate user [ADMIN]
router.delete(
  "/:id",
  requireAuth,
  requireRole("ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    if (req.user!.id === req.params.id) {
      res.status(403).json({ error: "You cannot deactivate yourself." });
      return;
    }
    if (ORKAAUTH_ENABLED) {
      refuseLocalDeactivation(res);
      return;
    }
    try {
      const targetId = asString(req.params.id);
      await prisma.$transaction(async (tx) => {
        // Unlinking Discord too: integrations.ts also checks `active`, this
        // is defense in depth so a deactivated account has no chat identity.
        const target = await tx.user.update({
          where: { id: targetId },
          data: { active: false, revoked: true, discordUserId: null },
        });
        const grants = await tx.accessGrant.updateMany({
          where: { userId: targetId, active: true },
          data: { active: false },
        });
        await writeAudit(
          {
            action: "USER_DEACTIVATED",
            ...actor(req),
            metadata: { targetUserId: target.id, targetEmail: target.email, grantsRevoked: grants.count },
          },
          tx,
        );
      });
      res.json({ message: "User deactivated and all grants revoked." });
    } catch {
      res.status(404).json({ error: "User not found." });
    }
  },
);

// POST /api/users/bulk-delete — deactivate multiple users + revoke grants [ADMIN]
// Requires the caller to have already confirmed via the "type approve" UI flow;
// each deactivation is written to the immutable AuditLog.
router.post(
  "/bulk-delete",
  requireAuth,
  requireRole("ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    const { userIds } = req.body;
    if (!Array.isArray(userIds) || userIds.length === 0) {
      res.status(400).json({ error: "userIds must be a non-empty array." });
      return;
    }
    if (userIds.includes(req.user!.id)) {
      res.status(403).json({ error: "You cannot deactivate yourself." });
      return;
    }
    if (ORKAAUTH_ENABLED) {
      refuseLocalDeactivation(res);
      return;
    }
    try {
      const targets = await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, name: true, email: true },
      });

      await prisma.$transaction([
        prisma.user.updateMany({
          where: { id: { in: userIds } },
          data: { active: false, revoked: true, discordUserId: null },
        }),
        prisma.accessGrant.updateMany({
          where: { userId: { in: userIds }, active: true },
          data: { active: false },
        }),
        prisma.auditLog.createMany({
          data: auditRows(
            targets.map((t) => ({
              action: "USER_BULK_DEACTIVATED" as const,
              ...actor(req),
              metadata: { targetUserId: t.id, targetName: t.name, targetEmail: t.email },
            })),
          ),
        }),
      ]);

      res.json({ message: `${targets.length} user(s) deactivated and grants revoked.` });
    } catch (error) {
      console.error("[Bulk Deactivate Users]", error);
      res.status(500).json({ error: "Failed to deactivate users." });
    }
  },
);

// PATCH /api/users/me/notifications — toggle notificationsOn [ALL]
router.patch(
  "/me/notifications",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const { notificationsOn } = req.body;
    if (typeof notificationsOn !== "boolean") {
      res.status(400).json({ error: "notificationsOn must be a boolean." });
      return;
    }
    const user = await prisma.user.update({
      where: { id: req.user!.id },
      data: { notificationsOn },
    });
    res.json({ notificationsOn: user.notificationsOn });
  },
);

// PATCH /api/users/:id/profile — update department, startDate, clearanceLevel [ADMIN]
router.patch(
  "/:id/profile",
  requireAuth,
  requireRole("ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    const { department, startDate, clearanceLevel, managedCollectionIds } = req.body;
    console.log("PROFILE UPDATE BODY:", req.body);
    // OrkaAuth sign-in on (§5): clearance and international access are
    // OrkaVault groups, changed through OrkaAuth's admin API; the department
    // is an Org- group (OrkaHR / portal), which an app token can't change.
    // startDate and managed collections stay local.
    const viaOrkaAuth: string[] = [];
    if (ORKAAUTH_ENABLED) {
      const targetId = asString(req.params.id)!;
      const { internationalAccess } = req.body;
      const current = await prisma.user.findUnique({
        where: { id: targetId },
        select: { department: true, clearanceLevel: true, internationalAccess: true },
      });
      if (!current) {
        res.status(404).json({ error: "User not found." });
        return;
      }
      if (department !== undefined && department !== current.department) {
        res.status(409).json({
          error: "Departments come from OrkaAuth (OrkaHR). Change it there; OrkaVault picks it up at the person's next sign-in.",
          code: "orkaauth_managed",
        });
        return;
      }
      const wantedClearance: string | null | undefined =
        clearanceLevel === undefined ? undefined : clearanceLevel || null;
      if (wantedClearance && !CLEARANCE_LEVELS.includes(wantedClearance)) {
        res.status(400).json({ error: "Unknown clearance level." });
        return;
      }
      if (internationalAccess !== undefined && typeof internationalAccess !== "boolean") {
        res.status(400).json({ error: "internationalAccess must be true or false." });
        return;
      }
      try {
        if (wantedClearance !== undefined && wantedClearance !== current.clearanceLevel) {
          await setClearanceViaOrkaAuth(req, targetId, wantedClearance);
          viaOrkaAuth.push("clearanceLevel");
        }
        if (internationalAccess !== undefined && internationalAccess !== current.internationalAccess) {
          await setInternationalViaOrkaAuth(req, targetId, internationalAccess);
          viaOrkaAuth.push("internationalAccess");
        }
      } catch (error) {
        sendRoleError(res, error, "Profile change");
        return;
      }
    }
    try {
      const updated = await prisma.user.update({
        where: { id: asString(req.params.id) },
        data: {
          ...(department !== undefined && !ORKAAUTH_ENABLED && { department }),
          ...(startDate !== undefined && {
            startDate: startDate ? new Date(startDate) : undefined,
          }),
          ...(clearanceLevel !== undefined && !ORKAAUTH_ENABLED && { clearanceLevel: clearanceLevel ?? null }),
          ...(managedCollectionIds !== undefined && {
            managedCollections: {
              set: managedCollectionIds.map((id: string) => ({ id }))
            }
          }),
        },
        include: { managedCollections: true },
      });
      // Field names only, never values.
      const fields = ORKAAUTH_ENABLED
        ? [
            ...viaOrkaAuth,
            ...Object.entries({ startDate, managedCollectionIds })
              .filter(([, v]) => v !== undefined)
              .map(([k]) => k),
          ]
        : Object.entries({ department, startDate, clearanceLevel, managedCollectionIds })
            .filter(([, v]) => v !== undefined)
            .map(([k]) => k);
      if (fields.length > 0) {
        await writeAudit({
          action: "USER_PROFILE_UPDATED",
          ...actor(req),
          metadata: { targetUserId: updated.id, fields },
        });
      }
      res.json(safeUser(updated));
    } catch (e) {
      console.error("[Profile Update Error]", e);
      res.status(400).json({ error: "Failed to update profile. Please check the provided data." });
    }
  },
);

// POST /api/users/me/favorites/:accountId — add to favorites [ALL]
router.post(
  "/me/favorites/:accountId",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = await prisma.user.update({
        where: { id: req.user!.id },
        data: {
          favorites: { push: req.params.accountId },
        },
      });
      // Deduplicate in memory in case of concurrent pushes
      const uniqueFavorites = Array.from(new Set(user.favorites));
      if (uniqueFavorites.length !== user.favorites.length) {
        await prisma.user.update({
          where: { id: req.user!.id },
          data: { favorites: uniqueFavorites },
        });
      }
      res.json({ message: "Added to favorites", favorites: uniqueFavorites });
    } catch {
      res.status(500).json({ error: "Failed to add favorite." });
    }
  },
);

// DELETE /api/users/me/favorites/:accountId — remove from favorites [ALL]
router.delete(
  "/me/favorites/:accountId",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
      if (!user) {
        res.status(404).json({ error: "User not found" });
        return;
      }
      const newFavorites = user.favorites.filter((id) => id !== req.params.accountId);
      await prisma.user.update({
        where: { id: req.user!.id },
        data: { favorites: newFavorites },
      });
      res.json({ message: "Removed from favorites", favorites: newFavorites });
    } catch {
      res.status(500).json({ error: "Failed to remove favorite." });
    }
  },
);

// PATCH /api/users/:id/gap-extend — Extend user access by 6 months (GAP transition)
router.patch(
  "/:id/gap-extend",
  requireAuth,
  requireRole("ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = await prisma.user.findUnique({
        where: { id: asString(req.params.id) },
      });
      if (!user) {
        res.status(404).json({ error: "User not found." });
        return;
      }

      // Reset the start date to today, so offboarding is pushed 6 months out
      const updated = await prisma.user.update({
        where: { id: asString(req.params.id) },
        data: { startDate: new Date() },
      });

      await writeAudit({
        action: "USER_GAP_EXTENDED",
        ...actor(req),
        metadata: { extendedUserId: updated.id, name: updated.name },
      });

      res.json({ message: "User access extended by 6 months." });
    } catch (error) {
      console.error("[GAP Extend Error]", error);
      res.status(500).json({ error: "Failed to extend user access." });
    }
  }
);

export default router;
