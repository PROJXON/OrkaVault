# Admin action: require new MFA for everyone
Date: 2026-12-03

## Why
Every TOTP secret enrolled between 2026-07-22 and 2026-12-03 was sent to
api.qrserver.com (fixed in `2026-12-03-mfa-qr-local.md`). Fixing the code
doesn't un-leak those secrets, so admins need a one-click way to make every
user enroll a fresh one. It's reusable for any future incident (e.g. a
vulnerable package that could have seen secrets).

## Design
- Users **keep signing in with their current factor** during the reset, so
  no account ever drops to password-only (which would let anyone with a
  password enroll their own authenticator first). After sign-in,
  `requireAuth` allows nothing but MFA setup.
- **Everyone is signed out** (`tokensValidAfter`), so a session opened with
  a leaked secret has to pass the password check again.
- **All remembered devices are removed**, and none can be registered while
  the reset is pending (that code came from the secret being replaced).
- The new secret is stored as `mfaPendingSecret` and becomes active only
  once a code from it is verified.

## What changed
- `prisma/schema.prisma` (User): `mfaPendingSecret String?`,
  `mfaResetRequired Boolean @default(false)`, `tokensValidAfter DateTime?`.
  Additive with defaults, safe for `prisma db push`.
- `config/auditActions.ts`: `MFA_RESET_FORCED` (metadata: counts, optional
  reason), `MFA_REENROLLED`.
- `middleware/auth.ts`: `isTokenRevoked()` and `hasCurrentMfa()` helpers;
  `requireAuth` rejects revoked tokens (401) and holds reset-pending users
  at the MFA-setup allow-list (403 `mfaSetupRequired` + `mfaResetRequired`);
  `req.user.mfaResetRequired`.
- `routes/auth.ts`: `/refresh` rejects revoked refresh tokens. `/mfa/setup`
  writes `mfaPendingSecret` and is refused while MFA is on and current
  (before, it overwrote the **active** secret, so an open session could
  silently swap the second factor). `/mfa/enable` verifies the pending
  secret, activates it, clears the reset flag. `/mfa/verify` skips device
  registration while a reset is pending. `/mfa/disable` also clears the
  pending secret.
- `routes/users.ts`: GET `/mfa/reset-status`, POST `/mfa/force-reset`
  [ADMIN] (one transaction + audit row). **Also fixed:** `GET /api/users`
  and the approve/decline/role/enddate/profile responses spread the whole
  User row minus `passwordHash` only, so **every user's `mfaSecret` was
  sent to admins' browsers**. They now go through `safeUser()`, which also
  strips `mfaSecret` and `mfaPendingSecret`.
- `routes/misc.ts` (SSE) and `routes/integrations.ts` (Discord): same
  revoked-token / `hasCurrentMfa` gates, since they don't use `requireAuth`.
- `routes/profile.ts`: `/profile/me` returns `mfaResetRequired`.
- Frontend: `App.jsx` / `DashboardLayout.jsx` treat a pending reset like
  "no MFA" (redirect to /profile, setup-only shell). `Profile.jsx` shows a
  "Set up a new authenticator" note (delete the old OrkaVault entry in the
  app, then scan) and clears this browser's orphaned device key after
  re-enrolling. `Settings.jsx` → Policies: "Require new MFA for everyone"
  card (status count, optional reason, danger button, kit `Confirm` with
  typed `RESET`); on success the admin is signed out too.
- Docs: `ARCHITECTURE.md` (auth + users rows, User model),
  `apiDocs/rest-api.md` changelog (two new audit actions).

## Hardening pass (OWASP Top 10 review, same day)
A review against A01/A02/A04/A07/A09 found these gaps, now closed:
- **A07, no per-account limit on code guessing.** `/mfa/verify` was limited
  per IP only, and `/mfa/enable` and `/mfa/disable` not at all. New
  `services/mfaGuard.ts` `checkTotp()`: 10 wrong codes per 15 min per
  account → locked (429), plus a 90 s replay refusal. Used by verify,
  enable, disable and the reset step-up.
- **A07, codes could be replayed at sign-in** within their 30 s window. Now
  refused (`CODE_REPLAYED`).
- **A01/A04, the reset button needed only a session.** It now requires a
  fresh authenticator code (step-up) and is behind `apiKeyStepUpLimiter`
  (`MFA_RESET_STEPUP_FAILED` on failure).
- **Race: a device registered at the same moment as the reset** could
  survive. Now device sign-in is refused while a reset is pending, and
  finishing re-enrollment deletes the user's devices again in the same
  transaction.
- **Temp MFA tokens from before the sign-out** (5-minute password-proven
  tokens) are now rejected (`SESSION_REVOKED`). The sign-out cutoff is
  rounded *up* to the next second, so no token from the same second
  survives.
- **A09:** `MFA_ENABLE_FAILED` (catches someone trying to take over a
  re-enrollment), new `LOGIN_FAILED` reasons.

Known remaining risks (not fixed here; the first two were fixed later the
same day in `2026-12-03-mfa-encryption-and-ip-blocking.md`):
- **A02: `mfaSecret` is stored in plaintext in Postgres.** A database leak
  or backup leak exposes every TOTP secret. It should be encrypted at rest
  with the existing KMS (`services/kms.ts`). This is the biggest one left.
- Lockout and replay state are in memory: a restart clears them, and a
  scaled-out API would count per instance (same as all current limiters).
- Lockout can be used to annoy: someone with a user's *password* can lock
  that user's code checks for 15 min.
- Someone who has both the password and the leaked secret can still
  complete the re-enrollment before the real user. TOTP alone can't stop
  that; watch `MFA_REENROLLED` / `MFA_ENABLE_FAILED`.

## Verification
Backend `tsc --noEmit` clean (after `prisma generate`). Changed JSX files
pass a TypeScript syntax parse (Vite can't start in this sandbox). Not
run end to end (no DB here), so check after deploy:
1. Settings → Policies → Require new MFA → type RESET + your current code
   → you're signed out. (A wrong code keeps the dialog open with an error.)
2. Sign in with password + your **current** code → only the MFA setup page.
3. Scan the new QR, enter the code → app is usable; the old code no longer works.
4. Audit log shows `MFA_RESET_FORCED`, then `MFA_REENROLLED` per user.

## Notes / gotchas
- Anyone mid-way through first-time MFA setup at deploy time must click
  "Set up MFA" again (the old flow kept the secret in `mfaSecret`).
- Users who never turned on MFA aren't flagged (they're already held at
  setup); they're only signed out.
- Someone who already holds both a user's password and the leaked secret
  can still complete the re-enrollment ahead of that user. That is
  unavoidable with TOTP alone. Watch the audit log for `MFA_REENROLLED`
  rows from unexpected IPs, and if passwords may also have leaked, reset
  those as well.
