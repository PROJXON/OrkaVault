/**
 * Audit action catalog (Phase 4c, shaped for Phase 4d §1a).
 *
 * The single source of truth for every AuditLog.action string. Writes go
 * through services/audit.ts, whose `action` parameter is typed as
 * AuditAction, so an uncatalogued or misspelled action fails `tsc`.
 * Phase 4d's REST API docs page serves this catalog.
 *
 * Existing action strings must never be renamed: Audit.jsx,
 * AccessHistoryModal and OrkaSecurity filter on them.
 *
 * `metadata` describes the keys a row may carry. It documents field NAMES
 * only. Never put secrets, password/OTP values, tokens, custom-field values
 * or key material into audit metadata.
 */

export type AuditCategory =
  | "Authentication"
  | "Users"
  | "Credentials"
  | "Access"
  | "Policies & content"
  | "Organization settings"
  | "API keys"
  | "External API"
  | "Workspace monitoring"
  | "System";

interface AuditActionInfo {
  category: AuditCategory;
  description: string;
  metadata?: Record<string, string>;
}

export const AUDIT_ACTIONS = {
  // ─── Authentication ────────────────────────────────────────────────────
  LOGIN_SUCCESS: {
    category: "Authentication",
    description: "A user signed in.",
    metadata: { method: "password | google | mfa_totp | mfa_device" },
  },
  LOGIN_FAILED: {
    category: "Authentication",
    description: "A sign-in attempt failed. userId is set when the account is known.",
    metadata: {
      method: "password | google | mfa_totp | mfa_device",
      reason:
        "UNKNOWN_EMAIL | NO_PASSWORD | BAD_PASSWORD | INACTIVE | BAD_GOOGLE_TOKEN | BAD_TEMP_TOKEN | DEVICE_NOT_REGISTERED | DEVICE_SIG_FAILED | BAD_CODE | CODE_REPLAYED | MFA_LOCKED | SESSION_REVOKED | DEVICE_DURING_RESET",
      attemptedEmail: "only when the account is unknown (trimmed, max 254 chars)",
    },
  },
  ADMIN_SETUP_FAILED: {
    category: "Authentication",
    description: "Registration with an invalid first-admin setup token.",
    metadata: { attemptedEmail: "the email the request tried to register" },
  },
  MFA_ENABLED: { category: "Authentication", description: "A user turned on two-factor authentication." },
  MFA_DISABLED: { category: "Authentication", description: "A user turned off two-factor authentication." },
  MFA_RESET_FORCED: {
    category: "Authentication",
    description:
      "An admin required every user to enroll a new MFA secret: all sessions signed out, remembered devices removed.",
    metadata: {
      usersFlagged: "how many users must now re-enroll",
      devicesRemoved: "how many remembered devices were removed",
      reason: "the admin's stated reason (free text, optional)",
    },
  },
  MFA_REENROLLED: {
    category: "Authentication",
    description: "A user enrolled a new MFA secret after an admin-required MFA reset.",
  },
  MFA_DISABLE_FAILED: {
    category: "Authentication",
    description: "An attempt to turn off two-factor authentication used a wrong code.",
    metadata: { reason: "BAD | REPLAY | LOCKED" },
  },
  MFA_ENABLE_FAILED: {
    category: "Authentication",
    description: "An attempt to finish MFA setup (first time or a required re-enrollment) used a wrong code.",
    metadata: { reason: "BAD | REPLAY | LOCKED", reenrollment: "true when this was an admin-required re-enrollment" },
  },
  AUTH_IP_BLOCKED: {
    category: "Authentication",
    description:
      "An IP address made 10 failed sign-in, MFA or step-up attempts in 15 minutes and was blocked from signing in (10 min, then 30 min, 1 h, 24 h on repeat).",
    metadata: {
      ip: "the blocked IP address",
      minutes: "how long the block lasts",
      strike: "which block this is for the IP (1 = first)",
      lastReason: "the reason of the failure that triggered it",
    },
  },
  AUTH_BLOCK_CLEARED: {
    category: "Authentication",
    description: "An admin lifted a sign-in block (an IP block or an account's MFA lockout).",
    metadata: {
      scope: "IP | MFA_USER",
      ip: "the IP, for an IP block",
      targetUserId: "the account, for an MFA lockout",
      from: "when the block would have ended",
    },
  },
  MFA_RESET_STEPUP_FAILED: {
    category: "Authentication",
    description: "An admin tried to require new MFA for everyone but the fresh authenticator code was wrong.",
    metadata: { reason: "BAD_CODE | REPLAY | MFA_NOT_ENABLED" },
  },
  MFA_DEVICE_REMOVED: {
    category: "Authentication",
    description: "A user removed a registered MFA device.",
    metadata: { deviceId: "the removed device's id" },
  },
  ORKAAUTH_SIGNIN_SUCCESS: {
    category: "Authentication",
    description: "A user signed in through OrkaAuth (single sign-on).",
    metadata: {
      sessionId: "the OrkaAuth session id from the token",
      created: "true when this sign-in created the OrkaVault user",
    },
  },
  ORKAAUTH_SIGNIN_REFUSED: {
    category: "Authentication",
    description: "An OrkaAuth sign-in was refused. userId is set when the account is known.",
    metadata: {
      reason:
        "NO_ACCESS (no OrkaVault role) | STALE_STATE (sign-in link expired or reused) | NOT_COMPLETED | TOKEN_ENDPOINT | BAD_TOKEN | EMAIL_IN_USE | INACTIVE",
      sessionId: "when a token was verified",
    },
  },
  ORKAAUTH_SIGNOUT: {
    category: "Authentication",
    description:
      "A user signed out of OrkaVault (OrkaAuth sign-in). This also ends their OrkaAuth portal session and every other app's session.",
    metadata: {
      sessionId: "when the session was still valid",
      everywhere: "true when OrkaAuth confirmed every session ended; false when it couldn't be reached",
    },
  },
  ORKAAUTH_WEBHOOK_APPLIED: {
    category: "Authentication",
    description: "OrkaAuth told OrkaVault to end a user's sessions (disabled, signed out everywhere, role revoked, offboarded).",
    metadata: {
      type: "user.disabled | user.signed_out_everywhere | role.revoked | user.offboarded",
      deliveryId: "OrkaAuth's delivery id",
      targetUserId: "the user whose sessions ended",
      targetEmail: "",
      grantsRevoked: "user.offboarded only: number of access grants revoked",
    },
  },
  ORKAAUTH_WEBHOOK_REJECTED: {
    category: "Authentication",
    description: "A call to the OrkaAuth webhook endpoint failed its signature, timestamp or body check.",
    metadata: { reason: "id | timestamp | signature | body" },
  },
  PASSWORD_CHANGED: { category: "Authentication", description: "A user changed their own sign-in password." },
  PASSWORD_CHANGE_FAILED: {
    category: "Authentication",
    description: "A password change was rejected because the current password was wrong.",
  },

  // ─── Users ─────────────────────────────────────────────────────────────
  USER_REGISTERED: {
    category: "Users",
    description: "A new user registered.",
    metadata: { pending: "true when the account waits for admin approval" },
  },
  USER_APPROVED: {
    category: "Users",
    description: "An admin approved a pending registration.",
    metadata: { targetUserId: "", targetEmail: "" },
  },
  USER_DECLINED: {
    category: "Users",
    description: "An admin declined a pending registration.",
    metadata: { targetUserId: "", targetEmail: "" },
  },
  USER_ROLE_CHANGED: {
    category: "Users",
    description: "A user's role was changed.",
    metadata: { targetUserId: "", targetEmail: "", from: "previous role", to: "new role", via: "orkaauth when the change was made through OrkaAuth" },
  },
  USER_END_DATE_CHANGED: {
    category: "Users",
    description: "A user's offboarding end date was changed.",
    metadata: { targetUserId: "", from: "previous end date or null", to: "new end date or null" },
  },
  USER_DEACTIVATED: {
    category: "Users",
    description: "A user was deactivated and their grants revoked.",
    metadata: { targetUserId: "", targetEmail: "", grantsRevoked: "number of grants revoked" },
  },
  USER_BULK_DEACTIVATED: {
    category: "Users",
    description: "A user was deactivated as part of a bulk action.",
  },
  USER_PROFILE_UPDATED: {
    category: "Users",
    description: "An admin edited another user's profile.",
    metadata: { targetUserId: "", fields: "names of the changed fields only" },
  },
  USER_GAP_EXTENDED: {
    category: "Users",
    description: "A user's access gap period was extended.",
  },
  ORKAAUTH_ROLE_CHANGE_REFUSED: {
    category: "Users",
    description: "OrkaAuth refused a role, clearance or international-access change an admin made in OrkaVault.",
    metadata: { targetUserId: "", group: "the OrkaVault group", action: "grant | revoke", status: "OrkaAuth's HTTP status", reason: "OrkaAuth's reason, when given" },
  },
  SIGNUP_APPROVED: {
    category: "Users",
    description: "An admin approved a self-sign-up waiting in OrkaAuth. Approval grants no roles.",
    metadata: { signupId: "OrkaAuth's sign-up id", targetEmail: "" },
  },
  SIGNUP_DECLINED: {
    category: "Users",
    description: "An admin declined a self-sign-up waiting in OrkaAuth.",
    metadata: { signupId: "OrkaAuth's sign-up id", targetEmail: "", reason: "the admin's stated reason (free text, optional)" },
  },
  DISCORD_LINKED: {
    category: "Users",
    description: "A user linked their Discord account.",
    metadata: { discordUserId: "" },
  },

  // ─── Credentials ───────────────────────────────────────────────────────
  ACCOUNT_CREATED: { category: "Credentials", description: "A credential was created." },
  ACCOUNT_SUBMITTED: { category: "Credentials", description: "A credential was submitted for QA review." },
  ACCOUNT_UPDATED: { category: "Credentials", description: "A credential was edited." },
  QA_APPROVED: { category: "Credentials", description: "A submitted credential passed QA review." },
  QA_REJECTED: { category: "Credentials", description: "A submitted credential was rejected in QA review." },
  ACCOUNT_DELETED: { category: "Credentials", description: "A credential was deleted." },
  ACCOUNT_BULK_DELETED: { category: "Credentials", description: "A credential was deleted in a bulk action." },
  WORKSPACE_ACCOUNT_AUTO_CREATED: {
    category: "Credentials",
    description: "A credential was created automatically from Google Workspace.",
  },
  PASSWORD_REVEALED: { category: "Credentials", description: "A password was revealed." },
  QR_CODE_REVEALED: { category: "Credentials", description: "A TOTP QR code was revealed." },
  OTP_REVEALED: { category: "Credentials", description: "A one-time code was revealed." },

  // ─── Access ────────────────────────────────────────────────────────────
  ACCESS_REQUESTED: { category: "Access", description: "A user requested access to a credential." },
  ACCESS_APPROVED: { category: "Access", description: "An access request was approved." },
  ACCESS_DENIED: { category: "Access", description: "An access request was denied." },
  GRANT_UPDATED: {
    category: "Access",
    description: "An access grant's type was changed.",
    metadata: { accessType: "VIEW_90S | TEMP_24H | ONGOING" },
  },
  GRANT_REVOKED: { category: "Access", description: "An access grant was revoked." },

  // ─── Policies & content ────────────────────────────────────────────────
  CONTENT_PUBLISHED: { category: "Policies & content", description: "A policy or banner version was published." },
  CONTENT_ACCEPTED: { category: "Policies & content", description: "A user accepted a policy version." },

  // ─── Organization settings ─────────────────────────────────────────────
  ORG_POLICY_CHANGED: {
    category: "Organization settings",
    description: "An organization setting was created, changed or deleted (includes audit log retention).",
    metadata: { key: "setting name", from: "previous value", to: "new value" },
  },
  COLLECTION_CREATED: { category: "Organization settings", description: "A collection was created.", metadata: { collectionId: "", name: "" } },
  COLLECTION_UPDATED: { category: "Organization settings", description: "A collection was edited.", metadata: { collectionId: "", name: "" } },
  COLLECTION_DELETED: { category: "Organization settings", description: "A collection was deleted.", metadata: { collectionId: "", name: "" } },
  DEPARTMENT_CREATED: { category: "Organization settings", description: "A department was created.", metadata: { departmentId: "", name: "" } },
  DEPARTMENT_UPDATED: { category: "Organization settings", description: "A department was edited.", metadata: { departmentId: "", name: "" } },
  DEPARTMENT_DELETED: { category: "Organization settings", description: "A department was deleted.", metadata: { departmentId: "", name: "" } },

  // ─── API keys ──────────────────────────────────────────────────────────
  API_KEY_CREATED: {
    category: "API keys",
    description: "An admin created an external API key.",
    metadata: { apiKeyId: "", name: "", last4: "", scopes: "", expiresAt: "ISO date or null" },
  },
  API_KEY_REGENERATED: {
    category: "API keys",
    description: "An admin regenerated an external API key (the old key is revoked).",
    metadata: { oldApiKeyId: "", newApiKeyId: "", name: "", last4: "", expiresAt: "ISO date or null" },
  },
  API_KEY_REVOKED: {
    category: "API keys",
    description: "An admin revoked an external API key.",
    metadata: { apiKeyId: "", name: "", last4: "" },
  },
  API_KEY_STEPUP_FAILED: {
    category: "API keys",
    description: "Creating or regenerating an API key failed the authenticator-code check.",
    metadata: {
      reason:
        "BAD_CODE | REPLAY | MFA_NOT_ENABLED | STEP_UP_REQUIRED (OrkaAuth sign-in: the last authenticator check is older than 5 minutes)",
    },
  },

  // ─── External API ──────────────────────────────────────────────────────
  EXTERNAL_API_AUTH_FAILED: {
    category: "External API",
    description: "A request to the external audit API was rejected (capped at 100 rows per hour).",
    metadata: {
      reason: "MISSING | MALFORMED | INVALID | REVOKED | EXPIRED | SCOPE",
      apiKeyId: "when the key exists",
      apiKeyName: "when the key exists",
    },
  },

  // ─── Workspace monitoring ──────────────────────────────────────────────
  WORKSPACE_ALERT_ACKNOWLEDGED: {
    category: "Workspace monitoring",
    description: "An admin acknowledged a flagged Google Workspace event.",
    metadata: { eventId: "", eventType: "e.g. suspicious_login | oauth_token_grant", workspaceUserEmail: "the Workspace account the event is about" },
  },
  WORKSPACE_ALERTS_BULK_ACKNOWLEDGED: {
    category: "Workspace monitoring",
    description: "An admin acknowledged every flagged Google Workspace event that was still open.",
    metadata: { count: "number of events acknowledged" },
  },

  // ─── System ────────────────────────────────────────────────────────────
  AUDIT_BACKUP_RUN: {
    category: "System",
    description: "The audit log retention backup ran.",
    metadata: { backedUp: "rows moved to CSV", deletedBackups: "old CSV files removed", trigger: "manual | cron" },
  },
} as const satisfies Record<string, AuditActionInfo>;

export type AuditAction = keyof typeof AUDIT_ACTIONS;
