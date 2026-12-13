/**
 * Auth Routes — Registration, Login, Google OAuth, Logout, Me
 */
import { Router, Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { webcrypto } from "crypto";
import { generateSecret, generateURI } from "otplib";
import { checkTotp, TOTP_ERRORS } from "../services/mfaGuard";
import { encryptMfaSecret } from "../services/mfaCrypto";
import { ipBlockGuard } from "../services/authThrottle";
import { prisma } from "../lib/prismaClient";
import {
  requireAuth,
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
  isTokenRevoked,
  hasCurrentMfa,
  AuthenticatedRequest,
  JwtPayload,
  JWT_SECRET,
  authCookieOptions,
} from "../middleware/auth";
import { notifyAdmins, notifyUser } from "../services/notifications";
import { OAuth2Client } from "google-auth-library";
import { asString, clientIp } from "../utils/reqValue";
import { issueCsrfToken, clearCsrfCookie } from "../middleware/csrf";
import { authLimiter } from "../middleware/rateLimit";
import { writeAudit, writeAuditSafe, attemptedEmail } from "../services/audit";
import type { AuditAction } from "../config/auditActions";
import { ORKAAUTH_ENABLED, absentWhenOrkaAuth, orkaAuthConfig } from "../config/orkaauth";
import { cookieNames } from "../services/orkaauthSession";
import { orkaAuthSignOut } from "./orkaauth";
import {
  pendingAcceptances,
  recordAcceptances,
  resolveCurrentVersions,
} from "../services/legalAcceptance";

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

const router = Router();

// Auth tokens live only in httpOnly cookies — never in a JSON body — so
// page JavaScript (and therefore any XSS) can't read them.
const ACCESS_MAX_AGE = 8 * 60 * 60 * 1000; // 8 hours
const REFRESH_MAX_AGE = 7 * 24 * 60 * 60 * 1000; // 7 days

function setAccessCookie(res: Response, accessToken: string) {
  res.cookie("accessToken", accessToken, { ...authCookieOptions(), maxAge: ACCESS_MAX_AGE });
}

function setAuthCookies(res: Response, payload: JwtPayload) {
  setAccessCookie(res, generateAccessToken(payload));
  res.cookie("refreshToken", generateRefreshToken(payload), {
    ...authCookieOptions(),
    maxAge: REFRESH_MAX_AGE,
  });
}

// GET /api/auth/csrf — issue a CSRF token (see middleware/csrf.ts). Public:
// login/register are protected too, so it has to work before sign-in.
router.get("/csrf", issueCsrfToken);

// GET /api/auth/mode — public: which sign-in the frontend shows (Phase 11b).
// Flag off: {orkaauth: false} and nothing else. Flag on: the portal URL (for
// "Sign out everywhere" / account links) and whether a step-up is waiting
// for the sign-in to restart (routes/orkaauth.ts /stepup). No other config.
router.get("/mode", (req: Request, res: Response) => {
  if (!ORKAAUTH_ENABLED) {
    res.json({ orkaauth: false });
    return;
  }
  res.json({
    orkaauth: true,
    portalUrl: orkaAuthConfig().portalUrl,
    stepUpPending: Boolean(req.cookies?.[cookieNames().stepUp]),
  });
});

// OrkaAuth sign-in on (Phase 11b §5): the local sign-in routes are absent.
// /me, /csrf, /acknowledge and /logout stay (policy acceptance is OrkaVault's).
router.use(["/register", "/login", "/refresh", "/google", "/mfa"], absentWhenOrkaAuth);

// POST /api/auth/register
router.post("/register", ipBlockGuard, authLimiter, async (req: Request, res: Response) => {
  const { name, email, password, department, startDate, googleId, avatarUrl, acceptedVersions } = req.body;
  if (!name || !email || !password || !department || !startDate) {
    res
      .status(400)
      .json({
        error:
          "Name, email, password, department, and start date are required.",
      });
    return;
  }
  // NEW-FEAT §4.3: the Terms checkbox is required. This also covers the
  // Google path: /google never creates users, it hands the profile back to
  // the Register page, which submits here. Both versions must be the
  // current ones (the text the checkbox linked to).
  const accepted = await resolveCurrentVersions([
    { key: "TERMS", version: String(acceptedVersions?.TERMS ?? "") },
    { key: "PRIVACY", version: String(acceptedVersions?.PRIVACY ?? "") },
  ]).catch(() => null);
  if (!accepted || !accepted.ok) {
    res.status(400).json({
      error: "You must accept the current Terms of Use and Privacy notice to register. Reload the page if you've had it open a while.",
      ...(accepted && !accepted.ok && { currentVersions: accepted.currentVersions }),
    });
    return;
  }

  try {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      res.status(409).json({ error: "A user with this email already exists." });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const isFirstUser = (await prisma.user.count()) === 0;

    if (isFirstUser) {
      if (!process.env.SETUP_TOKEN) {
        res.status(500).json({ error: "Server misconfiguration: SETUP_TOKEN is not set." });
        return;
      }
      if (req.body.setupToken !== process.env.SETUP_TOKEN) {
        await writeAuditSafe({
          action: "ADMIN_SETUP_FAILED",
          metadata: { attemptedEmail: attemptedEmail(email) },
          req,
        });
        res.status(403).json({ error: "Invalid setup token for first-time admin registration." });
        return;
      }
    }

    const user = await prisma.user.create({
      data: {
        name,
        email,
        passwordHash,
        department,
        startDate: new Date(startDate),
        role: isFirstUser ? "ADMIN" : "USER",
        active: isFirstUser, // BUG 8: first user auto-active as ADMIN
        googleId: googleId || null, // "" (plain signup) must not collide on the @unique constraint
        avatarUrl,
        contentAcceptances: {
          create: accepted.versions.map((v) => ({
            contentVersionId: v.id,
            key: v.key,
            ipAddress: clientIp(req),
            via: "registration",
          })),
        },
        // Nested create, so the rows can't go through writeAudit(); the
        // action names are still checked against the catalog via `satisfies`.
        auditLogs: {
          create: [
            {
              action: "USER_REGISTERED" satisfies AuditAction,
              metadata: { pending: !isFirstUser },
              ipAddress: clientIp(req),
              actorEmail: email,
            },
            ...accepted.versions.map((v) => ({
              action: "CONTENT_ACCEPTED" satisfies AuditAction,
              metadata: { key: v.key, version: v.version, bodySha256: v.bodySha256, via: "registration" },
              ipAddress: clientIp(req),
              actorEmail: email,
            })),
          ],
        },
      },
    });

    if (!isFirstUser) {
      // Notify all admins about new registration
      notifyAdmins(
        "New User Registration",
        `${name} (${email}) has registered and is pending approval.`,
        "REGISTRATION_APPROVED",
      );
    }

    res.status(201).json({
      message: isFirstUser
        ? "Admin account created. You can log in immediately."
        : "Registration successful. Your account is pending admin approval.",
      userId: user.id,
      active: user.active,
    });
  } catch (error) {
    console.error("[Register]", error);
    res.status(500).json({ error: "Registration failed." });
  }
});

// POST /api/auth/login
router.post("/login", ipBlockGuard, authLimiter, async (req: Request, res: Response) => {
  const { email, password } = req.body;
  if (!email || !password) {
    res.status(400).json({ error: "Email and password are required." });
    return;
  }

  try {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !user.passwordHash) {
      // Both the unknown-email and the bad-password path write a row, so
      // their timing stays similar (no new enumeration signal).
      await writeAuditSafe({
        action: "LOGIN_FAILED",
        userId: user?.id ?? null,
        actorEmail: user?.email,
        metadata: user
          ? { method: "password", reason: "NO_PASSWORD" }
          : { method: "password", reason: "UNKNOWN_EMAIL", attemptedEmail: attemptedEmail(email) },
        req,
      });
      res.status(401).json({ error: "Invalid credentials." });
      return;
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      await writeAuditSafe({
        action: "LOGIN_FAILED",
        userId: user.id,
        actorEmail: user.email,
        metadata: { method: "password", reason: "BAD_PASSWORD" },
        req,
      });
      res.status(401).json({ error: "Invalid credentials." });
      return;
    }

    if (!user.active) {
      await writeAuditSafe({
        action: "LOGIN_FAILED",
        userId: user.id,
        actorEmail: user.email,
        metadata: { method: "password", reason: "INACTIVE" },
        req,
      });
      res
        .status(403)
        .json({ error: "Your account is pending admin approval." });
      return;
    }

    if (user.mfaEnabled) {
      const challenge = webcrypto.randomUUID();
      const tempToken = jwt.sign(
        { userId: user.id, purpose: "mfa_verification", challenge },
        JWT_SECRET,
        { expiresIn: "5m" }
      );
      res.json({
        mfaRequired: true,
        tempToken,
        challenge,
      });
      return;
    }

    setAuthCookies(res, {
      userId: user.id,
      email: user.email,
      role: user.role,
    });
    await writeAuditSafe({
      action: "LOGIN_SUCCESS",
      userId: user.id,
      actorEmail: user.email,
      metadata: { method: "password" },
      req,
    });

    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
      pendingAcceptances: await pendingAcceptances(user.id),
    });
  } catch (error) {
    console.error("[Login]", error);
    res.status(500).json({ error: "Login failed." });
  }
});

// POST /api/auth/refresh
router.post("/refresh", authLimiter, async (req: Request, res: Response) => {
  const refreshToken = req.cookies?.refreshToken;
  if (!refreshToken) {
    res.status(400).json({ error: "Refresh token required." });
    return;
  }
  try {
    const decoded = verifyRefreshToken(refreshToken);
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
    });
    if (!user || !user.active) {
      res.status(401).json({ error: "User not found or inactive." });
      return;
    }
    if (isTokenRevoked(decoded as JwtPayload & { iat?: number }, user)) {
      res.status(401).json({ error: "Your session has ended. Please sign in again." });
      return;
    }
    const payload: JwtPayload = {
      userId: user.id,
      email: user.email,
      role: user.role,
    };
    setAccessCookie(res, generateAccessToken(payload));
    res.json({ message: "Token refreshed successfully" });
  } catch {
    res.status(401).json({ error: "Invalid refresh token." });
  }
});

// POST /api/auth/google
router.post("/google", ipBlockGuard, authLimiter, async (req: Request, res: Response) => {
  const { credential } = req.body;
  if (!credential) {
    res.status(400).json({ error: "Google credential required." });
    return;
  }

  try {
    let ticket;
    try {
      ticket = await googleClient.verifyIdToken({
        idToken: credential,
        audience: process.env.GOOGLE_CLIENT_ID,
      });
    } catch (verifyError) {
      console.error("[Google Auth] Token verification failed:", verifyError);
      await writeAuditSafe({
        action: "LOGIN_FAILED",
        metadata: { method: "google", reason: "BAD_GOOGLE_TOKEN" },
        req,
      });
      res.status(500).json({ error: "Google authentication failed." });
      return;
    }
    const payload = ticket.getPayload();
    if (!payload || !payload.email) {
      await writeAuditSafe({
        action: "LOGIN_FAILED",
        metadata: { method: "google", reason: "BAD_GOOGLE_TOKEN" },
        req,
      });
      res.status(400).json({ error: "Invalid Google token payload." });
      return;
    }

    const { email, name, picture, sub: googleId } = payload;

    // Check if user already exists
    let user = await prisma.user.findUnique({ where: { email } });

    if (user) {
      // If user exists but doesn't have a googleId or avatarUrl, update them
      if (!user.googleId || (!user.avatarUrl && picture)) {
        user = await prisma.user.update({
          where: { id: user.id },
          data: {
            googleId,
            ...(picture && !user.avatarUrl && { avatarUrl: picture }),
          },
        });
      }

      if (!user.active) {
        await writeAuditSafe({
          action: "LOGIN_FAILED",
          userId: user.id,
          actorEmail: user.email,
          metadata: { method: "google", reason: "INACTIVE" },
          req,
        });
        res.status(403).json({ error: "Your account is pending admin approval." });
        return;
      }

      if (user.mfaEnabled) {
        const challenge = webcrypto.randomUUID();
        const tempToken = jwt.sign(
          { userId: user.id, purpose: "mfa_verification", challenge },
          JWT_SECRET,
          { expiresIn: "5m" }
        );
        res.json({
          action: "login",
          mfaRequired: true,
          tempToken,
          challenge,
        });
        return;
      }

      // Log them in
      setAuthCookies(res, {
        userId: user.id,
        email: user.email,
        role: user.role,
      });
      await writeAuditSafe({
        action: "LOGIN_SUCCESS",
        userId: user.id,
        actorEmail: user.email,
        metadata: { method: "google" },
        req,
      });

      res.json({
        action: "login",
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
        },
        pendingAcceptances: await pendingAcceptances(user.id),
      });
      return;
    } else {
      // User does not exist, return data to auto-fill registration
      res.json({
        action: "register",
        data: {
          name,
          email,
          avatarUrl: picture,
          googleId,
        },
      });
      return;
    }
  } catch (error) {
    console.error("[Google Auth]", error);
    res.status(500).json({ error: "Google authentication failed." });
  }
});

// GET /api/auth/me
router.get("/me", requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ ...req.user, pendingAcceptances: req.pendingAcceptances ?? [] });
});

// POST /api/auth/acknowledge — accept every pending policy at once
// (NEW-FEAT §4.2, Phase 4b). Body: {acceptances: [{key, version}]}. Each
// version must be the current one, so a tab showing stale text can't
// accept it; on a mismatch the client gets currentVersions and reloads.
router.post("/acknowledge", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const list = req.body?.acceptances;
  if (!Array.isArray(list) || list.some((a) => typeof a?.key !== "string" || typeof a?.version !== "string")) {
    res.status(400).json({ error: "acceptances must be a list of {key, version}." });
    return;
  }

  try {
    const pending = req.pendingAcceptances ?? [];
    if (pending.length === 0) {
      res.json({ message: "Nothing to accept." });
      return;
    }
    const sent = new Map<string, string>(list.map((a: { key: string; version: string }) => [a.key, a.version]));
    const missing = pending.filter((p) => !sent.has(p.key)).map((p) => p.key);
    if (missing.length) {
      res.status(400).json({ error: "Every updated policy must be accepted together.", missing });
      return;
    }
    const resolved = await resolveCurrentVersions(pending.map((p) => ({ key: p.key, version: sent.get(p.key)! })));
    if (!resolved.ok) {
      res.status(400).json({
        error: "A policy was updated while this page was open. Review the latest version.",
        currentVersions: resolved.currentVersions,
      });
      return;
    }
    await recordAcceptances(req.user!.id, resolved.versions, clientIp(req), "gate");
    res.json({ message: "Recorded." });
  } catch (error) {
    console.error("[Acknowledge]", error);
    res.status(500).json({ error: "Failed to record acknowledgment." });
  }
});

// POST /api/auth/logout
router.post("/logout", (_req: Request, res: Response) => {
  if (ORKAAUTH_ENABLED) {
    orkaAuthSignOut(_req, res).catch((error) => {
      console.error("[Logout]", error);
      res.status(500).json({ error: "Sign-out failed." });
    });
    return;
  }
  // Same attributes the cookies were set with, or the browser keeps them.
  res.clearCookie("accessToken", authCookieOptions());
  res.clearCookie("refreshToken", authCookieOptions());
  clearCsrfCookie(res);
  res.json({ message: "Logged out successfully." });
});

// GET /api/auth/setup-status
router.get("/setup-status", async (req: Request, res: Response) => {
  try {
    const userCount = await prisma.user.count();
    res.json({ isFirstUser: userCount === 0 });
  } catch (error) {
    res.status(500).json({ error: "Failed to check setup status." });
  }
});

// POST /api/auth/mfa/setup — first enrollment, or the re-enrollment an admin
// required. The new secret waits in mfaPendingSecret until /mfa/enable
// verifies a code from it, so the active factor (mfaSecret) is never
// replaced by starting a setup. Refused while MFA is on and current: an
// open session must not be able to swap the second factor.
router.post("/mfa/setup", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (hasCurrentMfa(req.user!)) {
    res.status(400).json({ error: "MFA is already enabled." });
    return;
  }
  try {
    const secret = generateSecret();
    const otpauth = generateURI({ secret, label: req.user!.email, issuer: "OrkaVault" });

    await prisma.user.update({
      where: { id: req.user!.id },
      data: { mfaPendingSecret: encryptMfaSecret(req.user!.id, secret) },
    });

    res.json({ secret, otpauth });
  } catch (error) {
    console.error("[MFA Setup]", error);
    res.status(500).json({ error: "Failed to initiate MFA setup." });
  }
});

// POST /api/auth/mfa/enable
router.post("/mfa/enable", ipBlockGuard, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const { code } = req.body;
  if (!code) {
    res.status(400).json({ error: "Verification code is required." });
    return;
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
    });

    if (!user) {
      res.status(400).json({ error: "MFA setup has not been initiated." });
      return;
    }
    if (hasCurrentMfa(user)) {
      res.status(400).json({ error: "MFA is already enabled." });
      return;
    }
    if (!user.mfaPendingSecret) {
      res.status(400).json({ error: "MFA setup has not been initiated." });
      return;
    }

    const check = await checkTotp(user.id, code, user.mfaPendingSecret);
    if (check !== "ok") {
      await writeAuditSafe({
        action: "MFA_ENABLE_FAILED",
        userId: user.id,
        actorEmail: user.email,
        metadata: { reason: check.toUpperCase(), reenrollment: user.mfaResetRequired },
        req,
      });
      res.status(check === "locked" ? 429 : 400).json({ error: TOTP_ERRORS[check] });
      return;
    }

    const wasReset = user.mfaResetRequired;
    const pendingSecret = user.mfaPendingSecret;
    await prisma.$transaction(async (tx) => {
      // After a forced reset, also drop any remembered device that slipped in
      // while the reset was pending (e.g. registered in the same instant the
      // admin pressed the button), so no device outlives the old secret.
      if (wasReset) await tx.mfaDevice.deleteMany({ where: { userId: user.id } });
      await tx.user.update({
        where: { id: user.id },
        data: { mfaSecret: pendingSecret, mfaPendingSecret: null, mfaEnabled: true, mfaResetRequired: false },
      });
      await writeAudit(
        { action: wasReset ? "MFA_REENROLLED" : "MFA_ENABLED", userId: user.id, actorEmail: user.email, req },
        tx,
      );
    });

    res.json({ message: "MFA enabled successfully." });
  } catch (error) {
    console.error("[MFA Enable]", error);
    res.status(500).json({ error: "Failed to enable MFA." });
  }
});

// POST /api/auth/mfa/disable
router.post("/mfa/disable", ipBlockGuard, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const { code } = req.body;
  if (!code) {
    res.status(400).json({ error: "Verification code is required." });
    return;
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
    });

    if (!user || !user.mfaSecret || !user.mfaEnabled) {
      res.status(400).json({ error: "MFA is not enabled." });
      return;
    }

    const check = await checkTotp(user.id, code, user.mfaSecret);
    if (check !== "ok") {
      await writeAuditSafe({
        action: "MFA_DISABLE_FAILED",
        userId: user.id,
        actorEmail: user.email,
        metadata: { reason: check.toUpperCase() },
        req,
      });
      res.status(check === "locked" ? 429 : 400).json({ error: TOTP_ERRORS[check] });
      return;
    }

    await prisma.$transaction([
      prisma.mfaDevice.deleteMany({ where: { userId: user.id } }),
      prisma.user.update({
        where: { id: user.id },
        data: { mfaEnabled: false, mfaSecret: null, mfaPendingSecret: null },
      }),
    ]);
    await writeAuditSafe({ action: "MFA_DISABLED", userId: user.id, actorEmail: user.email, req });

    res.json({ message: "MFA disabled successfully." });
  } catch (error) {
    console.error("[MFA Disable]", error);
    res.status(500).json({ error: "Failed to disable MFA." });
  }
});

// POST /api/auth/mfa/verify
router.post("/mfa/verify", ipBlockGuard, authLimiter, async (req: Request, res: Response) => {
  const { tempToken, totpCode, signature, mfaDeviceId, deviceName, publicKey } = req.body;

  if (!tempToken) {
    res.status(400).json({ error: "Temporary MFA token is required." });
    return;
  }

  try {
    const method = signature ? "mfa_device" : "mfa_totp";
    let decoded: any;
    try {
      decoded = jwt.verify(tempToken, JWT_SECRET);
    } catch (err) {
      await writeAuditSafe({ action: "LOGIN_FAILED", metadata: { method, reason: "BAD_TEMP_TOKEN" }, req });
      res.status(401).json({ error: "Invalid or expired temporary MFA token." });
      return;
    }

    if (!decoded || decoded.purpose !== "mfa_verification") {
      await writeAuditSafe({ action: "LOGIN_FAILED", metadata: { method, reason: "BAD_TEMP_TOKEN" }, req });
      res.status(401).json({ error: "Invalid token purpose." });
      return;
    }

    const { userId, challenge } = decoded;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { mfaDevices: true },
    });

    if (!user || !user.active) {
      await writeAuditSafe({
        action: "LOGIN_FAILED",
        userId: user?.id ?? null,
        actorEmail: user?.email,
        metadata: { method, reason: "INACTIVE" },
        req,
      });
      res.status(401).json({ error: "User not found or deactivated." });
      return;
    }

    // A password check made before a forced sign-out doesn't carry over.
    if (isTokenRevoked(decoded, user)) {
      await writeAuditSafe({
        action: "LOGIN_FAILED",
        userId: user.id,
        actorEmail: user.email,
        metadata: { method, reason: "SESSION_REVOKED" },
        req,
      });
      res.status(401).json({ error: "Your sign-in expired. Please sign in again." });
      return;
    }

    const failMfa = (reason: string) =>
      writeAuditSafe({
        action: "LOGIN_FAILED",
        userId: user.id,
        actorEmail: user.email,
        metadata: { method, reason },
        req,
      });
    const succeedMfa = () =>
      writeAuditSafe({
        action: "LOGIN_SUCCESS",
        userId: user.id,
        actorEmail: user.email,
        metadata: { method },
        req,
      });

    if (signature) {
      if (!mfaDeviceId) {
        res.status(400).json({ error: "Device ID is required for signature verification." });
        return;
      }

      // While a forced reset is pending, the current code is the only way
      // in: no remembered device, not even one that slipped past the reset.
      if (user.mfaResetRequired) {
        await failMfa("DEVICE_DURING_RESET");
        res.status(401).json({ error: "Enter the code from your authenticator app." });
        return;
      }

      const device = user.mfaDevices.find((d) => d.id === mfaDeviceId);
      if (!device) {
        await failMfa("DEVICE_NOT_REGISTERED");
        res.status(401).json({ error: "Device not registered." });
        return;
      }

      let isValid = false;
      try {
        const jwk = JSON.parse(device.publicKey);
        const importedKey = await webcrypto.subtle.importKey(
          "jwk",
          jwk,
          { name: "ECDSA", namedCurve: "P-256" },
          true,
          ["verify"]
        );

        const signatureBuffer = Buffer.from(signature, "hex");
        const challengeBuffer = Buffer.from(challenge);

        isValid = await webcrypto.subtle.verify(
          { name: "ECDSA", hash: { name: "SHA-256" } },
          importedKey,
          signatureBuffer,
          challengeBuffer
        );
      } catch (cryptoError) {
        console.error("[MFA Verify] Cryptographic error:", cryptoError);
      }

      if (!isValid) {
        await failMfa("DEVICE_SIG_FAILED");
        res.status(401).json({ error: "Device cryptographic verification failed." });
        return;
      }

      await prisma.mfaDevice.update({
        where: { id: mfaDeviceId },
        data: { lastUsedAt: new Date() },
      });

      setAuthCookies(res, {
        userId: user.id,
        email: user.email,
        role: user.role,
      });
      await succeedMfa();

      res.json({
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
        },
        pendingAcceptances: await pendingAcceptances(user.id),
      });
      return;
    } else if (totpCode) {
      if (!user.mfaSecret) {
        res.status(400).json({ error: "MFA not configured." });
        return;
      }

      const check = await checkTotp(user.id, totpCode, user.mfaSecret);
      if (check !== "ok") {
        await failMfa(check === "bad" ? "BAD_CODE" : check === "replay" ? "CODE_REPLAYED" : "MFA_LOCKED");
        res.status(check === "locked" ? 429 : 401).json({ error: TOTP_ERRORS[check] });
        return;
      }

      let responseDeviceId: string | undefined = undefined;

      // No remembering devices while an admin-forced reset is pending: the
      // code just used came from the secret being replaced, and the device
      // would outlive that secret.
      if (deviceName && publicKey && !user.mfaResetRequired) {
        const newDevice = await prisma.mfaDevice.create({
          data: {
            userId: user.id,
            name: deviceName,
            publicKey: JSON.stringify(publicKey),
          },
        });
        responseDeviceId = newDevice.id;
      }

      setAuthCookies(res, {
        userId: user.id,
        email: user.email,
        role: user.role,
      });
      await succeedMfa();

      res.json({
        mfaDeviceId: responseDeviceId,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
        },
        pendingAcceptances: await pendingAcceptances(user.id),
      });
      return;
    } else {
      res.status(400).json({ error: "Either verification code or device signature is required." });
      return;
    }
  } catch (error) {
    console.error("[MFA Verify Route]", error);
    res.status(500).json({ error: "MFA verification failed." });
  }
});

// GET /api/auth/mfa/devices
router.get("/mfa/devices", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const devices = await prisma.mfaDevice.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
    });
    res.json(devices);
  } catch (error) {
    console.error("[MFA Devices List]", error);
    res.status(500).json({ error: "Failed to list MFA devices." });
  }
});

// DELETE /api/auth/mfa/devices/:id
router.delete("/mfa/devices/:id", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const id = asString(req.params.id);
  try {
    const device = await prisma.mfaDevice.findUnique({
      where: { id },
    });

    if (!device || device.userId !== req.user!.id) {
      res.status(404).json({ error: "Device not found." });
      return;
    }

    const deviceCount = await prisma.mfaDevice.count({
      where: { userId: req.user!.id }
    });

    if (deviceCount <= 1) {
      res.status(400).json({ error: "You need to set up a new MFA device before deleting the last one left." });
      return;
    }

    await prisma.mfaDevice.delete({
      where: { id },
    });
    await writeAuditSafe({
      action: "MFA_DEVICE_REMOVED",
      userId: req.user!.id,
      actorEmail: req.user!.email,
      metadata: { deviceId: id },
      req,
    });

    res.json({ message: "Device successfully revoked." });
  } catch (error) {
    console.error("[MFA Device Delete]", error);
    res.status(500).json({ error: "Failed to revoke device." });
  }
});

export default router;
