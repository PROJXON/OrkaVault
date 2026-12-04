# MFA secrets encrypted at rest, persistent lockouts, escalating IP blocks
Date: 2026-12-03

## Why
Follow-up to `2026-12-03-force-mfa-reenrollment.md` (its "known remaining
risks"):
1. TOTP secrets were plaintext in Postgres (OWASP A02): a DB dump or
   backup exposed everyone's second factor.
2. The per-account lockout and replay state were in memory, so a restart
   or redeploy wiped them.
3. The user asked to log attacking IPs and block them on an escalating
   ladder: 10 min, 30 min, 1 h, 24 h.

## What changed
- **`services/mfaCrypto.ts` (new):** AES-256-GCM with `MFA_ENCRYPTION_KEY`
  (env only, 32 bytes base64, server refuses to start without it), AAD =
  user id (a ciphertext moved to another row won't decrypt), format
  `v1:base64(iv|tag|ct)`. `encryptLegacyMfaSecrets()` runs at startup and
  converts existing plaintext rows (idempotent, compare-and-set per row).
  `/auth/mfa/setup` stores the pending secret encrypted; enable copies it
  as-is (same user, same AAD).
  - Note: `services/kms.ts` was NOT used. It's dead code and keeps its key
    in a local file that wouldn't survive a Render redeploy.
- **`services/authThrottle.ts` (new) + tables `AuthThrottle`,
  `UsedTotpCode`:**
  - IP: `writeAuditSafe()` now feeds every failed-authentication row
    (LOGIN_FAILED, MFA_*_FAILED, *_STEPUP_FAILED, PASSWORD_CHANGE_FAILED,
    ADMIN_SETUP_FAILED) into `recordIpFailure`. This is central, so future
    failure paths are covered automatically. Reasons a real user hits
    without guessing (`INACTIVE`, `SESSION_REVOKED`,
    `DEVICE_NOT_REGISTERED`, `DEVICE_DURING_RESET`) don't count. Otherwise,
    right after a forced MFA reset, every remembered browser in the office
    would add a failure to the shared office IP. 10 failures in 15 min →
    block: 10 min, 30 min, 1 h, then 24 h for every further offence. The
    ladder resets after a day with no new block. Each block writes
    `AUTH_IP_BLOCKED` (IP in metadata and `ipAddress`) and notifies admins
    (new NotifType `AUTH_IP_BLOCKED`, bell → Settings → Policies).
  - `ipBlockGuard` (429 + `Retry-After`) on register, login, google,
    mfa/verify, mfa/enable, mfa/disable, profile/password, users/mfa/
    force-reset, api-keys create/regenerate. Not on `/refresh` or ordinary
    API calls: a blocked shared IP keeps its existing sessions.
  - Counter updates run in a Serializable transaction so concurrent
    failures aren't lost.
  - Account (MFA_USER): 10 wrong codes / 15 min → 15 min lock, fixed. Not
    escalating, so a password holder can't lock the real user out for days.
  - Replay: `UsedTotpCode` primary key makes "first use wins" atomic; only a
    SHA-256 of userId + code is stored.
  - `sweepAuthThrottle()` hourly.
- **`services/mfaGuard.ts`:** now async and DB-backed; decrypts the secret
  for the check only. `services/apiKeys.ts` `verifyStepUp` now uses it too.
  Without that, the API-key step-up would have compared codes against the
  ciphertext, and it now also gets the shared lockout.
- **`routes/authBlocks.ts` (new, `/api/auth-blocks`, ADMIN):** list
  active blocks + last-24h failures; DELETE lifts a block (resets its
  ladder), `AUTH_BLOCK_CLEARED` in the same transaction.
- **Frontend:** Settings → Policies "Sign-in blocks" card (IP / account,
  blocked until, block number, last reason, unlock button);
  `NotificationBell` handles `AUTH_IP_BLOCKED`.
- `config/auditActions.ts`: `AUTH_IP_BLOCKED`, `AUTH_BLOCK_CLEARED`.
  `.env.example`: `MFA_ENCRYPTION_KEY`. `ARCHITECTURE.md` (route, services,
  models), `apiDocs/rest-api.md` changelog.
- Deploy steps for the user: `docs/mfa-security-deploy-steps.md`.

## Verification
`prisma generate` + backend `tsc --noEmit` clean; changed JSX parses. No
DB in this sandbox, so lockouts, the startup conversion and the UI are
untested at runtime. Test steps are in the deploy doc (§5).

## Unrelated prod bug fixed in passing
`PATCH /api/accounts/:id` set `healthLabel = "SSO"` for "Sign in via Google
Account" entries. That isn't a `HealthLabel` value (WEAK/MEDIUM/STRONG), so
every edit of an SSO entry failed with a 500 "Failed to update account."
(found while uploading a QR on prod). Now `STRONG`, the same as create.
Same sweep over SSO entries (`secretRef = "SSO_ONLY"`, no stored password):
- `POST /api/health/check/:id` tried to fetch the password and 500'd. It
  now returns 100/STRONG without fetching.
- `deleteSecret("SSO_ONLY")` is now a no-op in `secretManager.ts`. With
  GCP Secret Manager on, deleting (or bulk-deleting) an SSO entry passed
  the placeholder to GCP and failed.
All other `healthLabel` writes come from `scorePassword()` (always
WEAK/MEDIUM/STRONG).

## Notes / gotchas
- **`MFA_ENCRYPTION_KEY` must be set on Render before deploying**, and
  backed up. Losing it means every MFA user is locked out until their MFA
  columns are cleared in the database.
- Office NAT: everyone in an office shares one IP. 10 failures from the
  whole office in 15 min blocks sign-in for all of them (existing sessions
  keep working). Lift it in Settings → Policies → Sign-in blocks.
- IPs come from `trustedClientIp()` (right-most non-private XFF entry, the
  same as the rate limiters), so a forged X-Forwarded-For can't dodge a
  block or frame another IP.
- Found, NOT fixed (separate change, needs a data migration):
  `services/secretManager.ts` local fallback (used when Google Secret
  Manager isn't configured) encrypts vault passwords with AES-256-CBC, no
  integrity check. Its key is `SECRET_ENCRYPTION_KEY` padded or truncated
  to 32 chars, falling back to `DATABASE_URL` or a hard-coded default.
