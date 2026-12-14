# OrkaVault Architecture Map

Purpose: let Claude jump straight to the right file instead of exploring.
Read this before grepping the tree. Update it when files/routes/models are
added, renamed, or removed (see CLAUDE.md for the update rule).

## 1. High-level shape

Monorepo, two apps, no shared package:

```
backend/    Express + TypeScript API, Prisma/PostgreSQL, JWT auth
frontend/   React 19 + Vite, also packaged as an Electron desktop app
```

Frontend talks to backend only over HTTP (`VITE_API_URL`, default
`http://localhost:5001/api`). No server-side rendering, no monorepo tool
(no Nx/Turborepo) — each app has its own `package.json`/lockfile and is
run independently.

Domain: internal credential vault. Users request time-limited or ongoing
access to shared Accounts (credentials); Managers/Admins approve; secrets
are never stored in Postgres, only references (see §4).

## 2. Backend (`backend/`)

```
src/index.ts              Entry point: express app, route mounting, cron jobs (see "Cron jobs" below)
src/routes/                One router per resource, mounted in index.ts
src/middleware/
  auth.ts                  requireAuth (JWT cookie + DB active-check; with ORKAAUTH_ENABLED the OrkaAuth
                            session instead, see §5), requireRole(...roles),
                            authCookieOptions() shared by every auth cookie
  csrf.ts                  requireCsrf (global, unsafe methods), issueCsrfToken for GET /api/auth/csrf
  apiKey.ts                Phase 4c service-key auth for /api/external/v1/audit: externalApiGate (kill switch,
                            falls through to the ordinary 404 when off), requireApiKey(scope) (Bearer header only,
                            never cookies; same 401 body for every failure; capped EXTERNAL_API_AUTH_FAILED rows),
                            noStore
  rateLimit.ts             authLimiter (auth routes); cspReportLimiter (POST /api/csp-report);
                            externalAuthFailLimiter (per IP, 10 failed/15 min) + externalAuditLimiter (per key,
                            120/min) for the external audit API; apiKeyStepUpLimiter (per user, 5 failed TOTP
                            codes/15 min); vaultKeysLimiter/vaultWriteLimiter for Phase 5;
                            orkaAuthSignInLimiter (OrkaAuth sign-in redirects, 120/15 min per IP)
  errorHandler.ts          Last-mile error middleware
src/services/               Business logic used by routes, no HTTP here
src/config/contentRegistry.ts The admin-editable content keys (policies TERMS/PRIVACY/NOTICE/COOKIES,
                            banners NOTICE_BANNER/CONSENT_BANNER/REGISTER_TERMS_LABEL/POLICY_UPDATED_BANNER/
                            LEGAL_DRAFT_BANNER): kind, acceptance, maxLength, requiredAnchors. Mirrored by
                            frontend src/lib/contentRegistry.js. See services/content.ts.
src/config/orkaauth.ts      Phase 11b: ORKAAUTH_ENABLED (the OrkaAuth sign-in cutover flag, default off),
                            orkaAuthConfig() (issuer/token/JWKS/admin/external URLs, client id, redirect URI,
                            webhook secret, optional sign-up key; a missing required value stops startup
                            with the flag on), absentWhenOrkaAuth (router guard: the local-login routes
                            answer Express's own 404 with the flag on). Slug constant `orkavault`.
src/config/auditActions.ts  AUDIT_ACTIONS catalog (category, description, metadata keys) — the single source of
                            truth for every AuditLog.action string. `AuditAction = keyof typeof AUDIT_ACTIONS`
                            types services/audit.ts, so an uncatalogued action fails tsc. GET /api/docs/rest-api
                            serves it grouped by category, so the in-app REST API docs can't go stale.
src/apiDocs/rest-api.md     REST API docs body (Phase 4d), read once at startup by routes/docs.ts (dist/ falls
                            back to src/apiDocs, tsc doesn't copy .md). Not "docs/": root .gitignore ignores it. ADMIN-only, never in the frontend bundle.
                            No secrets/hostnames/env var names; `{{AUDIT_BASE_URL}}` is filled in by the frontend.
src/config/content-seed/    <KEY>.md: v1 text seeded by seedContent() for a key with no published version.
                            Read from the source tree at runtime (tsc doesn't copy .md into dist/).
src/scripts/                One-off/maintenance scripts run via ts-node, not imported by the app
src/utils/reqValue.ts       asString() — coerces req.params/req.query values (Express 5 types these
                            string | string[] | undefined; none of our routes repeat segments, so
                            it's always a single string at runtime)
src/lib/prismaClient.ts     The ONLY place PrismaClient is constructed — exports the shared `prisma`
                            singleton (+ re-exports enums/types from the generated client). Prisma 7
                            requires a driver adapter (PrismaPg) per instance, so every route/service/
                            script must `import { prisma } from "../lib/prismaClient"` instead of
                            constructing its own PrismaClient — otherwise each call site opens its own
                            connection pool.
src/generated/prisma/       Generated Prisma Client output (gitignored, regenerate with `npm run
                            prisma:generate`). Prisma 7's `prisma-client` generator no longer writes to
                            node_modules by default — see the `output` field in schema.prisma's
                            generator block.
prisma/schema.prisma        Source of truth for the data model. No `url`/`directUrl` in the datasource
                            block as of Prisma 7 — connection strings live in prisma.config.ts (CLI) and
                            src/lib/prismaClient.ts (app runtime, via DATABASE_URL + the driver adapter).
prisma.config.ts            CLI-only config (generate/db push/studio) — replaces the schema.prisma
                            datasource `url` for those commands as of Prisma 7.
```

### Route map (all mounted under `/api` in `src/index.ts`)

| Mount | File | Endpoints |
|---|---|---|
| `/api/auth` | `routes/auth.ts` | POST `/register`, `/login`, `/refresh`, `/google`, `/logout`, `/acknowledge`, `/mfa/setup`, `/mfa/enable`, `/mfa/disable`, `/mfa/verify`; GET `/me`, `/setup-status`, `/mfa/devices`, `/csrf` (public, issues the CSRF token); DELETE `/mfa/devices/:id`. `authLimiter` on register/login/refresh/google/mfa-verify. **MFA:** `/mfa/setup` and `/mfa/enable` refuse while MFA is on and current (no swapping the factor from an open session); setup writes `mfaPendingSecret`, enable verifies it and clears `mfaResetRequired` (audit `MFA_REENROLLED` after a forced reset, else `MFA_ENABLED`). While a forced reset is pending, `/mfa/verify` accepts only a TOTP code (no device sign-in, no new remembered device) and rejects temp tokens older than `tokensValidAfter`; finishing the re-enrollment deletes the user's devices again in the same transaction. All TOTP checks go through `services/mfaGuard.ts` (lockout → 429, replay). `/refresh` and `requireAuth` reject tokens older than `tokensValidAfter` (`isTokenRevoked`). **Policy acceptance (Phase 4b):** `/register` takes `acceptedVersions: {TERMS, PRIVACY}`, returns 400 (+ `currentVersions`) unless both are the current versions, and creates the two `ContentAcceptance` rows (`via: "registration"`) + `CONTENT_ACCEPTED` AuditLog rows in the same nested create as the user (`/google` never creates users; its `action: "register"` goes through `/register` too). `/me`, and the login responses of `/login`, `/google` and `/mfa/verify`, include `pendingAcceptances: [{key, title, currentVersion, requiredVersion, changeNote, publishedAt, firstTime}]`. `POST /acknowledge` [any authed user, also before MFA setup] `{acceptances: [{key, version}]}` must cover every pending policy in one call, each at its current version, else 400 (`missing` / `currentVersions`). See `services/legalAcceptance.ts`. GET `/mode` (public, Phase 11b) → flag off `{orkaauth: false}`; flag on `{orkaauth: true, portalUrl, stepUpPending}`. **With `ORKAAUTH_ENABLED`:** `/register`, `/login`, `/refresh`, `/google`, `/mfa/*` are absent (Express 404; an unsafe request without a CSRF token still gets the CSRF 403 first); `/logout` clears the OrkaAuth cookies too (no audit row; OrkaAuth records it, Phase 11g). |
| `/api/auth/orkaauth` | `routes/orkaauth.ts` | **Mounted only with `ORKAAUTH_ENABLED`** (Phase 11b; port of OrkaAuth's reference `oauth.js`), ahead of `/api/auth`. `orkaAuthSignInLimiter`. GET `/login?next=` → PKCE S256 + state + nonce in the httpOnly `oa_oauth` cookie (10 min), 303 to `<issuer>/oauth/authorize`; a pending step-up cookie supplies `next`. GET `/callback` → state check, code exchange, access + ID token verified (`services/orkaauthToken.ts`), User found by `id = sub` or created (name = email), groups mirrored onto the row, `active = true`, cookies `oa_at`/`oa_rt` set, 303 to `FRONTEND_URL + next`; token endpoint 403 / no OrkaVault role → 303 `/no-access`; any other failure → 303 `/signed-out?error=signin_failed`. POST `/logout` (CSRF) first ends **every** OrkaAuth session of the person (portal + all apps) via OrkaAuth `POST <admin API>/session/end` (`endOrkaAuthSessions`), then clears the cookies; JSON reply, never redirects to sign-in; OrkaAuth unreachable → cookies still cleared, 502 `orkaauth_signout_incomplete`. GET `/stepup?next=` → `oa_stepup` cookie, 303 to `<portal>/stepup?return_to=<FRONTEND_URL>/`. No audit rows (Phase 11g: sign-in and sign-out are in OrkaAuth's audit log); a refused callback logs `orkaauth.signin.refused` with its reason to the console. Cookies are `authCookieOptions()` + `Path=/`, `__Host-` prefixed when Secure. |
| `/api/users` | `routes/users.ts` | GET `/`, `/pending-count` [ADMIN, sidebar badge], `/mfa/reset-status` [ADMIN] `{pending, total}`; POST `/mfa/force-reset` [ADMIN] `{mfaCode, reason?}` (fresh-TOTP step-up via `mfaGuard` + `apiKeyStepUpLimiter`; failure → 403 `STEP_UP_FAILED` + `MFA_RESET_STEPUP_FAILED` row) → `{usersFlagged, devicesRemoved}`: one transaction sets `mfaResetRequired` on every MFA user, `tokensValidAfter = now` on every user (all signed out, the admin too), deletes every `MfaDevice`, writes `MFA_RESET_FORCED` (Settings → Policies "Require new MFA for everyone", typed RESET confirm); PATCH `/:id/approve`, `/:id/decline`, `/:id/role`, `/:id/enddate`, `/:id`, `/me/notifications`, `/:id/profile`, `/:id/gap-extend`; POST `/:id`, `/bulk-delete`; DELETE `/:id`; PATCH/DELETE `/me/favorites/:accountId` — `bulk-delete` [ADMIN] deactivates multiple users + revokes grants in one call (same soft-delete semantics as `DELETE /:id`), writes one `AuditLog` row per user. **With `ORKAAUTH_ENABLED` (Phase 11b):** `/mfa/*` absent (404); `/pending-count` always `{count: 0}` (sign-up and access requests are decided in OrkaAuth, Phase 11f); `PATCH /:id/role` (USER↔MANAGER only; an ADMIN target → 403 "portal only") and the `clearanceLevel` / new `internationalAccess` fields of `PATCH /:id/profile` go through OrkaAuth's admin API with the acting admin's token (`services/orkaauthRoles.ts`; refusals → fixed messages, audited in OrkaAuth), then the target's mirror is updated and their token cut so they refresh; a changed `department` → 409 `orkaauth_managed` (Org- groups come from OrkaHR); `DELETE /:id` and `bulk-delete` → 409 `orkaauth_managed` + `portalUrl` (disable in the portal). The `/signups*` routes were removed in Phase 11f. |
| `/api/accounts` | `routes/accounts.ts` | GET `/`, `/:id`; POST `/`, `/bulk-import`, `/:id/reveal`, `/:id/reveal-otp`, `/:id/reveal-qr`, `/:id/force-rotate`, `/bulk-delete`, `/sync-workspace`; PATCH `/:id/qa`, `/:id`, `/bulk-qr`; DELETE `/:id` — **largest route file**, holds reveal/rotation/QA/bulk-import logic. `reveal-qr` is **ADMIN only** (raw uploaded QR image, for re-provisioning); everyone else with access uses `reveal-otp` (computed 6-digit code, see `services/totp.ts`). `bulk-delete` [ADMIN] hard-deletes multiple accounts + their secrets (same semantics as `DELETE /:id`), writes one `AuditLog` row per account. `sync-workspace` [ADMIN] auto-creates a vault Account for every active Google Workspace user without one yet (`services/workspaceAccountSync.ts`) — create-only, never updates an existing entry; `isGoogleSSO: true`/`secretRef: "SSO_ONLY"` since these track access to each person's own Workspace login, not a shared password. **Custom fields**: `POST /` and `PATCH /:id` accept optional `customFields: [{id?, label, value}]` (PATCH: full replacement list; an existing `id` with `value: null` keeps its stored value). `GET /` and `GET /:id` return labels only (`customFields: [{id, label}]`); values only leave via `POST /:id/reveal` (`customFields: [{id, label, value}]` alongside `password`, same grant/scope/clearance/audit gates — also for SSO entries). See `services/customFields.ts`. **Entry types**: `POST /` takes optional `entryType` (`LOGIN` default / `SECURE_NOTE`); fixed after creation (PATCH rejects a change). For `SECURE_NOTE`, `password` carries the note body (≤10,000 chars, stored via `storeSecret` like a password, returned by `/:id/reveal` as `password`); username is stored `""`; no health scoring/reuse hash, no RotationSchedule (create + QA approve), `force-rotate` → 400, QR/SSO/refreshCycle fields dropped, and the GOOGLE_WORKSPACE QR requirement doesn't apply. Bulk import and workspace sync always create `LOGIN`. Rules in `services/entryTypes.ts` |
| `/api/requests` | `routes/requests.ts` | GET `/`, `/pending-count` [MANAGER/ADMIN, sidebar badge, same scope as GET `/`], `/last-approved/:accountId`; POST `/`; PATCH `/:id/approve`, `/:id/deny` — access-request workflow |
| `/api/directory` | `routes/directory.ts` | GET `/` — org directory listing (admin) |
| `/api/profile` | `routes/profile.ts` | GET/PATCH `/me`, POST `/me/avatar`, PATCH `/password`. With `ORKAAUTH_ENABLED`: `/password` absent (404), GET `/me` reports `mfaEnabled: true`, PATCH `/me` ignores `department` (it comes from the token). |
| `/api/policies` | `routes/policies.ts` | GET `/`; POST `/`, `/bulk`; PATCH/DELETE `/:id` — org-wide policy config |
| `/api/collections` | `routes/collections.ts` | GET `/`; POST `/`; PATCH/DELETE `/:id` — groups of Accounts managers are scoped to. GET `/` includes `managers` (id/name/email) and `accounts` (id/name/username/platformType/healthLabel, the attached Accounts) on each Collection. PATCH `/:id` also accepts `managerIds` (sets `Collection.managers`) — reciprocal to `PATCH /api/users/:id/profile`'s `managedCollectionIds`, same relation editable from either side |
| `/api/departments` | `routes/departments.ts` | GET `/` (public — Register.jsx needs it pre-auth); POST `/`, PATCH/DELETE `/:id` [ADMIN] — configurable department name list (Settings → Departments tab). DELETE reassigns users to 'Unspecified' before deleting (requires confirmation), except when deleting 'Unspecified' itself which is blocked if in use. `User.department` stays free-text, not a relation — see model comment in `schema.prisma` |
| `/api/workspace-activity` | `routes/workspaceActivity.ts` | GET `/` [ADMIN] — ingested Google Workspace login/OAuth-grant events (`WorkspaceActivityEvent`), filters `eventType`/`userEmail`/`flagged`/`reviewed` (`false` = not acknowledged yet)/`limit`. POST `/:id/acknowledge` [ADMIN] (Phase 9) marks one **flagged** event reviewed (`reviewedAt`/`reviewedById`; 400 if not flagged; idempotent, a second call writes no second row) + `WORKSPACE_ALERT_ACKNOWLEDGED` AuditLog row in the same tx. POST `/acknowledge-all` [ADMIN] does every open flagged event + one `WORKSPACE_ALERTS_BULK_ACKNOWLEDGED` row `{count}`. Open flagged events drive the admin's "Workspace alerts reviewed" loop step. Populated by the `ingestWorkspaceActivity` cron in `index.ts`; empty until Workspace monitoring is configured (see `services/googleWorkspace.ts`). Login-type rows (`login_success`/`login_failure`/`suspicious_login`) get an `inferredDevice` field attached at read time via `inferLikelyDevice()` — a best-effort guess (closest `WorkspaceDevice.lastSyncTime` for that user), computed from already-synced DB data only (no live Google calls in this route), NOT authoritative — Google's login events carry no real per-event device reference to join against. GET `/connected-apps` [ADMIN] — current per-user connected third-party OAuth apps (`ConnectedApp`, a snapshot not an event log), filters `userEmail`; populated by the `syncConnectedApps` cron. GET `/connected-apps/users` [ADMIN] — fast list of every active Workspace account + its last-known app count (one `users.list` call + one grouped DB query, no per-user `tokens.list`). GET `/connected-apps/top` [ADMIN] — most-connected apps org-wide by account count, grouped by `appName` (falls back to `clientId`), `limit` query param (default 5, max 20); reads cached rows only. Backs the Manage Console's Connected Apps pie chart + top-5 list. POST `/connected-apps/sync` [ADMIN] — syncs every active user in one call (slow on a large org — one `tokens.list` call per user); this is what the Connected Apps tab calls on load so every account's count is accurate immediately. POST `/connected-apps/sync/:userEmail` [ADMIN] — on-demand sync for one account only; used by the tab's per-account "Refresh" action. GET `/devices` [ADMIN] — per-user device inventory (`WorkspaceDevice`, a Cloud Identity Devices API snapshot, NOT correlated to `WorkspaceActivityEvent` rows — see model comment), filters `userEmail`. GET `/devices/users` [ADMIN] — fast list of every active Workspace account + its last-known device count (mirrors `/connected-apps/users`); backs the Devices tab's default view. POST `/devices/sync` [ADMIN] — manual full org resync (slow — `deviceUsers.list` caps at 20/page); a manual escape hatch, not called by the Devices tab. POST `/devices/sync/:userEmail` [ADMIN] — on-demand per-account sync (filtered Cloud Identity calls via `syncWorkspaceDevicesForUser`, not a full sweep); this is what the Devices tab calls when an account is expanded. GET `/recovery` [ADMIN] — stored snapshot of the **admin-set** `recoveryEmail`/`recoveryPhone` on each Workspace account (`WorkspaceRecoveryInfo`, Directory API `users.list`/`users.get`; NOT the user-set recovery info from myaccount.google.com, which Google exposes through no admin API), filters `userEmail`. GET `/recovery/users` [ADMIN] — every active Workspace account left-joined with its recovery snapshot, inline (one `users.list` + one DB read, no per-user Google calls) — backs the "Recovery" tab, which shows the pair directly with no expand step. POST `/recovery/sync` [ADMIN] — full org resync (one paginated `users.list`), no-op until Workspace monitoring is configured. POST `/recovery/sync/:userEmail` [ADMIN] — on-demand single-account resync (`users.get`); the Recovery tab's per-row "Refresh". |
| `/api/backups` | `routes/backups.ts` | GET `/`, `/:filename`; POST `/run` — all [ADMIN]. Audit-log CSV backups written by `services/auditBackup.ts`'s retention sweep (Settings → Backups tab controls the `AUDIT_LOG_RETENTION_DAYS`/`MAX_AUDIT_BACKUPS` `OrganizationPolicy` rows; `/run` triggers a sweep on demand). Files live in `backend/backups/` (gitignored), never in Postgres. |
| `/api/integrations` | `routes/integrations.ts` | POST `/discord/interactions` (unauthenticated in the JWT sense — Ed25519-signature-verified instead, see file header), `/gchat/events` (Google-bearer-token-verified), `/discord/link-code` [ALL]. Inbound approve/deny from the Discord/Google Chat alert buttons `services/webhookAlerts.ts` sends; shares logic with `PATCH /api/requests/:id/approve|deny` via `services/accessRequests.ts`. Discord needs an account-link step first (`User.discordUserId`, `Profile.jsx` "Link Discord"); Google Chat piggybacks on Workspace email, no linking needed. **Discord acts as the linked user without `requireAuth`, so `resolveActorByDiscordId` applies the same gates itself:** `active`, `hasCurrentMfa` (MFA on and no forced reset pending), and no pending policy acceptance (`hasPendingAcceptances`). Deactivating a user (decline / `DELETE /api/users/:id` / bulk-delete / the end-date cron) also clears `discordUserId`. `verifyDiscordSignature` rejects timestamps more than 5 minutes off (replay). See `docs/discord-google-chat-alerts-bot.md`. With `ORKAAUTH_ENABLED` the Discord resolver skips `hasCurrentMfa` (MFA is OrkaAuth's); `active` and the policy gate stay. **POST `/orkaauth/webhook`** (Phase 11b, registered only with the flag on; raw body via `express.raw` in `index.ts`, 64kb; CSRF-exempt) — OrkaAuth's HMAC-signed events, see `services/orkaauthWebhook.ts`: 401 `invalid_signature`, 400 `bad_body`, 200 `{duplicate: true}` for a seen delivery id, 200 `{received: true}`, 500 on a processing failure (OrkaAuth retries). |
| `/api/content` | `routes/content.ts` | Admin-editable policies and banners (Phase 4b, `services/content.ts`). **Public:** GET `/current` (every key's current `{key, version, title, body, draftBanner, publishedAt, requiresReacceptance, changeNote}` + `required: {KEY: version}`, `Cache-Control: max-age=60`, never drafts); GET `/:key/versions`, `/:key/versions/:version` (public for policy keys, ADMIN for banners). Public responses only carry the change note of re-acceptance versions; minor-fix/banner notes are internal. **Authed:** GET `/me/acceptances` (the caller's own `ContentAcceptance` history). **ADMIN:** GET `/admin/summary` (registry + current version + draft info + `activeUsers`), GET `/:key/history` (publisher, internal note, `acceptedBy` count, hash), GET/PUT/DELETE `/:key/draft` (PUT = autosave; creates the draft based on current; returns `staleBase`, `changed`, `warnings`), POST `/:key/publish` `{changeNote, requiresReacceptance, draftBanner?, allowTbd?}` (`requiresReacceptance` required for policies, rejected for banners; writes a `CONTENT_PUBLISHED` AuditLog row with the body hash). Mounted with a 512kb JSON limit. No route updates or deletes `ContentVersion`/`ContentAcceptance`. |
| `/api/api-keys` | `routes/apiKeys.ts` | All [ADMIN] + CSRF, `Cache-Control: no-store` (Phase 4c, `services/apiKeys.ts`). GET `/` (`?include=all` adds older revoked/expired; default: active + revoked/expired in the last 30 days) → `{keys: [{id, name, last4, scopes, createdAt, createdBy: {name, active}, expiresAt, lastUsedAt, revokedAt, revokedBy, status}], maxActive: 3, activeCount, externalApiEnabled}` — never `keyHash`. POST `/` `{name, expiresInDays: 30\|90\|365\|null, mfaCode}` and POST `/:id/regenerate` `{mfaCode, expiresInDays?}` need a fresh TOTP code (step-up, 90 s replay block, `apiKeyStepUpLimiter`; 403 `STEP_UP_FAILED`) and return the plaintext `key` **once**. Max 3 active keys (409 `KEY_LIMIT`, Serializable tx), name unique among active keys (409 `NAME_TAKEN`). Regenerate revokes the old key (`replacedById`) in the same tx, so it works at 3/3. DELETE `/:id` revokes, no step-up, idempotent. Every create/regenerate/revoke writes an `API_KEY_*` AuditLog row in the same tx and notifies all admins (`API_KEY_ALERT`). Not in `integrations.ts` on purpose (that file is unauthenticated webhooks). **With `ORKAAUTH_ENABLED` (Phase 11b):** no `mfaCode`; the step-up is the OrkaAuth token's `amr` TOTP timestamp, at most 5 minutes old, else 403 `{error: "step_up", code: "STEP_UP_REQUIRED"}` (+ `API_KEY_STEPUP_FAILED` reason `STEP_UP_REQUIRED`, not counted against the IP) and the frontend goes through `/api/auth/orkaauth/stepup`. |
| `/api/external/v1/audit` | `routes/externalAudit.ts` | **Service API key only** (`Authorization: Bearer oksec_…`, `middleware/apiKey.ts`) — no JWT, no cookies; OrkaSecurity pulls from here. Answers the ordinary 404 for every path unless `EXTERNAL_AUDIT_API_ENABLED=true`. Not CSRF-exempt, so non-GET → 403. GET `/` `?after=<seq ≥0>&limit=<1–1000, default 500>&action=A,B` (unknown/bad params → 400) → `{items, nextCursor, hasMore, serverTime}`: rows with `seq > after` and `timestamp < now − 30 s` (settle window, so a late-committing tx can't be skipped), ordered by `seq`, explicit select of every AuditLog column + `user {id, name, email, department, role, active}` + `account {id, name}`. GET `/status` → `{oldestSeq, newestSeq, retentionDays, serverTime}` for gap/retention-loss detection. Only write: `ApiKey.lastUsedAt`, at most once a minute per key. No AuditLog row per successful poll. Contract and runbook in `DEVHELP.md`. |
| `/api/docs` | `routes/docs.ts` | In-app documentation (Phase 4d). `requireAuth` + `Cache-Control: no-store` on the router. GET `/rest-api` [ADMIN] → `{markdown, actions: [{category, actions: [{action, description, metadata}]}], apiVersion: "v1", externalApiEnabled}`; `markdown` is `src/apiDocs/rest-api.md`, `actions` is `config/auditActions.ts`. This route is the real gate for `/docs/api`; the docs text is deliberately not in the public frontend bundle. |
| `/api/auth-blocks` | `routes/authBlocks.ts` | All [ADMIN]. GET `/` → active IP blocks / account MFA lockouts + anything with failures in the last 24 h `[{scope, key, label, name, blocked, lockedUntil, strikes, failures, lastFailureAt, lastReason}]`. DELETE `/:scope/:key` (scope `IP`\|`MFA_USER`) lifts a block and resets its ladder, `AUTH_BLOCK_CLEARED` row in the same tx. UI: Settings → Policies "Sign-in blocks". |
| `/api/home` | `routes/home.ts` | Phase 9, logic in `services/home.ts`, `Cache-Control: private, no-store`. GET `/` [ALL] → `{role, nextStep, mostAccessed, currentRequests, pastRequests, comingUp, scope, approvals, admin, loop}`; sections depend on the **real** role (`scope`/`approvals`/`loop` null for USER, `admin` null unless ADMIN). GET `/loop` [ALL] → `{loop}` (null for USER and for a MANAGER with no Collections), for the sidebar ring. Read-only except the `LoopProgress` insert, so no AuditLog row. |
| `/api` (misc) | `routes/misc.ts` | `/grants/me`, `/grants/:id`, `/notifications`, `/notifications/stream`, `/notifications/read-all`, `/notifications/:id/read`, `/audit`, GET `/integrations-status` [ADMIN; `{ workspace, discord, gchat, externalAuditApi }` each `ok`/`off` (`warn` reserved), booleans only, never URLs; feeds the sidebar's OS Integrations row], `/health/scores`, `/health/check/:id`, POST `/csp-report` (public, CSRF-exempt, `cspReportLimiter`, 8kb body; logs browser CSP violation reports) — `/notifications/stream` is a live SSE feed authenticated by the `accessToken` cookie (`EventSource` with `withCredentials: true`, no query token), verified by hand in the route rather than via `requireAuth` so failures are a bare 401 instead of a JSON body. Fed by `services/sseHub.ts`. With `ORKAAUTH_ENABLED` the stream uses the same OrkaAuth session check as `requireAuth` (`resolveOrkaAuthSession`). |

Every protected route uses `requireAuth` then optionally
`requireRole("MANAGER","ADMIN")` etc. from `middleware/auth.ts`. Role
enforcement is **server-side only** — never trust the frontend route
guards for security, they're UX only (see `frontend/src/App.jsx`).

Routes that let a MANAGER act on a specific `Account` (reveal, reveal-otp,
approve/deny an AccessRequest, health re-check) must also call
`isAccountInManagerScope(req.user, account.collectionId)` from
`middleware/auth.ts` — `requireRole` alone only checks the role, not
whether the account is inside that manager's assigned `Collection`s.
ADMIN is exempt from this check; USER goes through a separate
`AccessGrant` check instead. This was a real gap (fixed 2026-07-20, see
`buildlogs/`) — apply the same helper to any new Manager-reachable route
that touches an Account.

Separately, any route that lets a non-ADMIN request or reveal an Account's
secret must also call `meetsClearance(req.user.clearanceLevel,
account.requiredClearance)` from `services/clearance.ts` — a second,
independent gate from Collection scope (`POST /api/requests`, `PATCH
/api/requests/:id/approve`, `POST /api/accounts/:id/reveal`, `POST
/api/accounts/:id/reveal-otp` all call it). ADMIN is exempt; MANAGER is
gated by clearance in addition to Collection scope, not instead of it.

### Services (`src/services/`)

| File | Responsibility |
|---|---|
| `secretManager.ts` | Stores/fetches raw passwords. Prod: Google Cloud Secret Manager. Fallback (Render/Supabase/Dev): AES-256 encrypted string stored in PostgreSQL (safely decoupled using `SECRET_ENCRYPTION_KEY` env var). **Raw passwords never touch Postgres in plaintext** — only `Account.secretRef` (the encrypted token) is stored there. |
| `entryTypes.ts` | Per-`EntryType` rules table (`requiresUsername`, `scoresHealth`, `rotates`, `allowsTotpQr`, `allowsSso`, `maxSecretLength`) + `isEntryType` / `entryTypeRules`. Routes branch on these rules instead of comparing against `SECURE_NOTE`; adding a type = enum value + a row here + a row in `frontend/src/lib/entryTypes.js`. Health views (`/health/scores`, `/health/check/:id`, directory health distribution) only include `LOGIN`. |
| `customFields.ts` | Custom fields on Accounts. Labels are `AccountCustomField` rows; values are one JSON blob `{fieldId: value}` per account stored via `secretManager.ts` (ref on `Account.customFieldsSecretRef`, never serialized to clients) — one fetch per reveal, one secret version per edit. `validateCustomFields` (≤20 fields, label ≤64, value ≤4 KB, unique labels), `saveCustomFields` (replace-all; null value = keep existing), `readCustomFieldValues` (reveal only), `deleteCustomFieldsSecret` (account delete). Audit metadata records labels only, never values. |
| `kms.ts` | Envelope-encryption master key handling; falls back to a local key file (`backend/local_master.key`, gitignored) when GCP KMS isn't configured. |
| `health.ts` | Pure password-strength scoring function (0-100 → WEAK/MEDIUM/STRONG). No I/O. |
| `notifications.ts` | Creates `Notification` rows + sends email via Gmail API (console fallback in dev) + pushes to any live SSE connection via `sseHub.ts` for instant delivery. Fire-and-forget by design — a notification failure must never block the calling action. Rate-limited to 1 email/user/event-type/hour. |
| `sseHub.ts` | In-process Server-Sent-Events hub (`Map<userId, Set<Response>>`) backing `GET /api/notifications/stream` — lets `notifications.ts`'s `notifyUser()` push a new notification to an already-open tab immediately instead of waiting on `NotificationBell.jsx`'s 60s poll (still the fallback path). In-process only: doesn't work across multiple backend instances without a shared pub/sub. `disconnectUser(userId)` closes a user's open streams (OrkaAuth webhook ended their sessions). |
| `orkaauthToken.ts` | Phase 11b, port of OrkaAuth's reference `token.js` (contract: OrkaAuth `src/integration/GUIDE.md`). `verifyOrkaAuthAccessToken` (JWKS from the configured URL only, ES256 pinned, `iss`, `aud === "orkavault"` as a string, `client_id`, `exp`, `aal2`, non-empty string `groups`), `verifyOrkaAuthIdToken` (aud = client id, nonce), `totpVerifiedAt` / `hasFreshTotp` (step-up), `groupsToAccess(groups, departmentNames)`: the one place groups become `{role, clearanceLevel, internationalAccess, department}` (Owner/Admin → ADMIN, Manager, User; highest clearance tier; `OrkaVault-International`; `Org-<PascalCase>` ↔ Department name, else `Unspecified`; exact matches only; no role group → null = no access). jose is ESM-only, loaded lazily with `require` the first time a token is checked, so flag-off never loads it. |
| `orkaauthSession.ts` | Phase 11b, port of `session.js`. Cookie names `oa_at` / `oa_rt` / `oa_oauth` / `oa_stepup` (`__Host-` when Secure), `setSession` / `clearSession`, `tokenRequest` (form POST + `client_id`; `TokenEndpointError` carries the status), refresh with rotation (concurrent refreshes of one token share one exchange for 10 s), `syncUserFromClaims` (User by `id = sub`, created on first sign-in; mirrors role/clearance/international/department onto the row; only the callback sets `active = true` and updates the email; never merges by email), `resolveOrkaAuthSession` (access cookie → else refresh → `isTokenRevoked` against `tokensValidAfter` → **`sessionAlive`: OrkaAuth `GET <admin API>/session` on every request**, ended = cookies cleared + 401, unreachable = 503 `orkaauth_unavailable`; fails closed). `endOrkaAuthSessions` (sign-out everywhere). The SSE stream re-checks `sessionAlive` every 15 s. |
| `orkaauthRoles.ts` | Phase 11b, port of `roles.js`. `setRoleViaOrkaAuth` (USER↔MANAGER, grant before revoke), `setClearanceViaOrkaAuth`, `setInternationalViaOrkaAuth`: `POST <admin API>/users/{sub}/roles/grant|revoke` with the acting admin's OrkaAuth access token; revoke `409 not_held` counts as done; other refusals → `OrkaAuthRoleError` with a fixed message (OrkaAuth audits the refusal). After success, updates the target's mirror and moves `tokensValidAfter` to now (never backwards) so their next request refreshes. |
| `orkaauthWebhook.ts` | Phase 11b, port of `webhooks.js`. `verifyWebhookSignature` (UUID id, timestamp within 5 min, `v1=` HMAC-SHA256 over `<id>.<timestamp>.<raw body>` keyed with the whole `whsec_…`, constant time), `handleOrkaAuthWebhook`: body id = signed id; replay store `OrkaAuthWebhookDelivery`; one transaction per delivery. `user.disabled` → `tokensValidAfter = now` (rounded up) + `active = false`; `user.signed_out_everywhere` / `role.revoked` → cutoff only; `user.offboarded` → cutoff + today's deactivation cleanup (inactive, revoked, Discord unlinked, grants revoked); then `sseHub.disconnectUser`. Unknown `sub` → 2xx, nothing. Deliveries are audited in OrkaAuth (Phase 11g); here only `user.offboarded` writes `USER_DEACTIVATED` (`via: "orkaauth"`, grants revoked); rejections log `orkaauth.webhook.rejected` to the console. `pruneOrkaAuthWebhookDeliveries` (cron). |
| `redis.ts` | Redis client for JTI/session cache, with an in-memory `Map` fallback if Redis is unreachable. |
| `csvImport.ts` | Dependency-free CSV parser (quoted fields/commas/newlines) used by `POST /api/accounts/bulk-import`. |
| `webhookAlerts.ts` | Chat alerts (`sendChatAlert`) to Discord/Google Chat incoming webhooks for `ACCESS_REQUESTED`/`ACCESS_APPROVED`/`ACCESS_DENIED` and the three `WORKSPACE_*` events below. Webhook URLs read from `OrganizationPolicy` (`DISCORD_WEBHOOK_URL`, `GCHAT_WEBHOOK_URL`), configured on `Settings.jsx`'s Alerts tab. Fire-and-forget like `notifications.ts` — a chat-platform outage never blocks the calling handler. Called from `routes/requests.ts` and `services/googleWorkspace.ts`. `ACCESS_REQUESTED` alerts include inline Approve/Deny buttons (handled by `routes/integrations.ts`) when `payload.requestId` is set — see `docs/discord-google-chat-alerts-bot.md`. |
| `accessRequests.ts` | `approveAccessRequest`/`denyAccessRequest` — the actual AccessRequest state-change + `AccessGrant` creation + notify/audit logic, factored out of `routes/requests.ts` so `routes/integrations.ts` (chat-originated approve/deny) can't drift from the web path's clearance/collection-scope checks. Throws `RequestActionError` with a `code` (`CONFLICT`/`FORBIDDEN`/`CLEARANCE`/`NOT_FOUND`) that each caller maps to its own response shape (HTTP status vs. chat message). |
| `discordSignature.ts` | `verifyDiscordSignature` — Ed25519 signature check for Discord's Interactions Endpoint POSTs, implemented with Node's built-in `crypto` (no new dependency) by wrapping Discord's raw hex public key in the fixed SPKI DER header `crypto.createPublicKey` expects. |
| `discordLink.ts` | In-memory one-time-code store (10 min TTL) for the `Profile.jsx` "Link Discord" flow → `/orkavault link <code>` in Discord. Same disposable-cache pattern as `redis.ts`'s JTI fallback; losing codes on restart is fine since the user just re-generates one. |
| `googleWorkspace.ts` | Three things, same domain-wide-delegation credential: (1) Polls the Google Admin SDK Reports API (`activities.list`, "login"/"token") for Workspace login and OAuth-grant *events* org-wide, persists to `WorkspaceActivityEvent` (append-only), and flags events per `evaluateAlert` (Google's suspicious-login signal, any new OAuth grant, or a login outside the `WORKSPACE_ALLOWED_IPS`/`WORKSPACE_ALLOWED_COUNTRIES` `OrganizationPolicy` allow-lists — country matching is best-effort, only applied when Google's event happens to carry a country field). Flagged events notify via `notifyAdmins` + `sendChatAlert`. Also reads `networkInfo.regionCode`/`subdivisionCode` (approximate location, top-level fields on the Activity resource, not event parameters) — note there is deliberately no per-event device field: Google's `userDeviceInfo` is NOT populated for `login`/`token` events at all (confirmed against Google's own field-coverage list), regardless of device enrollment, so device data lives in (3) instead, uncorrelated to specific events. (2) `syncConnectedApps()` enumerates every active Workspace user (Directory API `users.list`) and syncs each one's current OAuth grants (`tokens.list`) into `ConnectedApp` — a current-state snapshot (upsert + delete-stale), not an event log, so it shows apps connected before monitoring existed too, unlike (1). Runs up to `CONNECTED_APPS_SYNC_CONCURRENCY` (10) users at once via `mapWithConcurrency`, not sequentially — both Directory API calls are wrapped in `withRetry429` (exponential backoff + jitter, honors `Retry-After`) since Admin SDK calls are free but rate-limited, not billed. (3) `syncWorkspaceDevices()`/`syncWorkspaceDevicesForUser()` call the **Cloud Identity Devices API** (a different API/scope — the full `cloud-identity.devices`, not `.readonly`; domain-wide delegation authorization is matched by exact scope string, and only the full scope was actually authorized here even though this code only ever calls `.list()` — needs Endpoint Verification/GCPW/Drive for Desktop actually installed on a device for it to show up there, mobile is usually automatic). `devices.list` + `devices.deviceUsers.list({parent: "devices/-", filter})` are joined by `deviceResourceId()` — the `{id}` segment shared by both resources' `name` field, NOT `Device.deviceId` (a separate identifier that doesn't reliably equal that segment; keying the join off it was a real bug here, silently nulling every Device-sourced field while DeviceUser-sourced fields like `managementState` populated fine). The per-user variant passes `filter: "email:<address>"` (same "Mobile device search fields" vocabulary the legacy Directory API uses) to scope both calls instead of walking the whole org — results are still filtered client-side to an exact email match since that filter is a partial/substring match per Google's docs. Upserts into `WorkspaceDevice`, another current-state snapshot. `getAuthClient()` caches a single JWT instance for the process lifetime rather than rebuilding one per call — important since (2) calls it once per active user; a fresh instance each time meant a fresh OAuth token exchange each time too, which was flooding (1)'s ingested events with token-exchange noise for the impersonated admin subject. `ingestWorkspaceActivity()` also filters out our own polling noise via `isOwnPollingNoise()` — domain-wide delegation makes our own API calls look, from Google's side, like the admin subject authorizing this client, which otherwise shows up as a fake `oauth_token_grant`. Primary check is an exact match on `getOwnClientId()` (the service account's own Client ID, from the same cached key file); fallback is any `oauth_token_grant` on `ADMIN_EMAIL` itself with a bare-numeric `client_id` (real third-party apps' client_ids always end in `.apps.googleusercontent.com`; only service accounts get a bare number), in case the exact match ever misses (e.g. a key rotation, or a Reports API value-encoding quirk). The `ConnectedApp` name-lookup fallback inside `ingestWorkspaceActivity()` (upgrading a fallback `appName` to a friendlier one already learned via (2)) is wrapped in its own try/catch deliberately — it's cosmetic, and must never be able to abort the main event-processing loop if that one lookup fails. Needs domain-wide delegation: `GOOGLE_WORKSPACE_ADMIN_EMAIL` env var + a service-account key file at `GOOGLE_WORKSPACE_SA_KEY_PATH` (default `backend/local_workspace_sa_key.json`, gitignored, same pattern as `local_master.key`). `isWorkspaceMonitoringConfigured()` gates all three — until both env vars are set, the crons no-op (logs once, not every tick). Driven by the `ingestWorkspaceActivity` (every 30 min), `syncConnectedApps` (every 6h), and `syncWorkspaceDevices` (every 6h) crons in `index.ts`. See `docs/google-workspace-admin-sdk-monitoring.md`. (4) `syncWorkspaceRecovery()`/`syncWorkspaceRecoveryForUser()` read the **admin-set** `recoveryEmail`/`recoveryPhone` fields via the Directory API (`users.list` full-org / `users.get` single) into `WorkspaceRecoveryInfo` — same current-state-snapshot + delete-stale pattern as (2)/(3), upsert on `userEmail`. Only the admin-console-managed recovery contacts are exposed by the API; a user's own recovery info set at myaccount.google.com is stored separately by Google and readable through no admin API. Uses the `admin.directory.user.readonly` scope already in `SCOPES` — no new scope or DWD re-authorization. Driven by the `syncWorkspaceRecovery` (every 6h) cron. |
| `content.ts` | Admin-editable content (Phase 4b). Versions are identified by their ISO-8601 UTC publish timestamp (seeded v1 keeps the legacy label `"2026-10-23"`). Per policy: **current** = latest published version (shown to users), **required** = latest version published with `requiresReacceptance` (a "minor fix" moves current, not required). In-process cache of all version metadata + current rows + required versions (invalidated on publish, reloaded after 60s so other instances catch up), so `requireAuth` never queries for them. `getCurrent`/`getAllCurrent`/`listVersions`/`getVersion`, `getDraft`/`saveDraft`/`discardDraft`, `publish` (validates: registry key, length, change note 1–300, every `requiredAnchors` heading still present via `headingIds()`, `[TBD` with the DRAFT banner off needs `allowTbd`, no publish of an unchanged draft), `seedContent()` (startup, idempotent: v1 from `config/content-seed/*.md` + backfill of Phase 4's User columns into `ContentAcceptance`). Heading ids: explicit `## Heading {#id}` or rehype-slug's slug, mirrored by `ContentMarkdown.jsx`. |
| `legalAcceptance.ts` | `pendingAcceptances(userId)` → the gated policies (TERMS/PRIVACY/NOTICE) the user hasn't accepted at or after their required version (one indexed `ContentAcceptance` query; required versions from the `content.ts` cache), with the required version's change note ("What changed") and `firstTime`. `hasPendingAcceptances` (SSE/Discord), `resolveCurrentVersions` (a client-sent version must be the current one), `recordAcceptances(userId, versions, ip, via)` (`ContentAcceptance` rows + `CONTENT_ACCEPTED` AuditLog rows `{key, version, bodySha256, via}` in one transaction). |
| `mfaGuard.ts` | `async checkTotp(userId, code, storedSecret)` → `ok \| bad \| replay \| locked`, used by every user-facing TOTP check (`/auth/mfa/verify`, `/enable`, `/disable`, `/users/mfa/force-reset` and API-key step-ups): decrypts the stored secret (`mfaCrypto`), per-account lockout + 90 s replay refusal, both in Postgres via `authThrottle`. `TOTP_ERRORS` messages. |
| `mfaCrypto.ts` | Encryption at rest for `User.mfaSecret` / `mfaPendingSecret`: AES-256-GCM, key `MFA_ENCRYPTION_KEY` (32 bytes base64; **server refuses to start without it**), AAD = user id, stored as `v1:` + base64(iv\|tag\|ct). `encryptMfaSecret`, `decryptMfaSecret` (still accepts legacy plaintext), `encryptLegacyMfaSecrets()` (startup, idempotent). Never read `mfaSecret` without `decryptMfaSecret`. |
| `authThrottle.ts` | Failed-attempt counters in `AuthThrottle` + replay rows in `UsedTotpCode` (Postgres, survive restarts). **IP:** `writeAuditSafe()` calls `recordIpFailure` for every `AUTH_FAILURE_ACTIONS` row (LOGIN_FAILED, MFA_*_FAILED, *_STEPUP_FAILED, PASSWORD_CHANGE_FAILED, ADMIN_SETUP_FAILED; reasons a real user hits by normal use such as `DEVICE_NOT_REGISTERED` are ignored); 10 in 15 min → block for 10 min, 30 min, 1 h, then 24 h (ladder resets after a clean day), `AUTH_IP_BLOCKED` row + admin notification. `ipBlockGuard` middleware (429 + Retry-After) on `/auth/register`, `/login`, `/google`, `/mfa/verify`, `/mfa/enable`, `/mfa/disable`, `/profile/password`, `/users/mfa/force-reset`, API-key create/regenerate. **MFA_USER:** 10 wrong codes / 15 min → 15 min lock (fixed). `claimTotpCode` (replay), `sweepAuthThrottle` (hourly). |
| `clearance.ts` | `meetsClearance(userLevel, requiredLevel)` — ranks the free-text clearance tiers (`CLEARANCE_TIERS`, shared shape with `frontend/src/lib/clearance.js`) and compares. Used wherever an Account's `requiredClearance` gates a User. |
| `totp.ts` | Decodes an uploaded authenticator QR image server-side (`jimp` + `jsqr`) to validate it and, on demand, compute the current 6-digit TOTP code (`otplib`) — the raw QR/secret itself is never handed out except to ADMIN via `reveal-qr`; everyone else only gets the rotating code via `reveal-otp`. |
| `auditBackup.ts` | Audit-log retention sweep: finds `AuditLog` rows older than the `AUDIT_LOG_RETENTION_DAYS` `OrganizationPolicy` (disabled/unset = keep forever), writes them to a CSV under `backend/backups/` (`seq` first column; actor email / account name fall back to the snapshots), then purges them from Postgres — write-then-delete, so a failed write never loses rows. Trims old backup files down to `MAX_AUDIT_BACKUPS` (default 10) after each sweep. `runAuditRetentionSweep(trigger, actor?, req?)` writes an `AUDIT_BACKUP_RUN` row whenever retention is configured. Driven by the `checkAuditRetention` cron in `index.ts` (every 24h) and by `POST /api/backups/run`. `getRetentionDays()` is also used by the external API's `/status`. |
| `audit.ts` | **The one write path for AuditLog** (Phase 4c). `writeAudit(input, client = prisma)` throws (use inside transactions, pass `tx`); `writeAuditSafe(input)` never throws (security events like logins, where a failed audit write must not become a 500); `auditRow`/`auditRows` build data synchronously for array `$transaction([...])` / `createMany`. Stamps the `actorEmail`/`accountName` snapshots (looks them up if not passed) and `ipAddress` via `clientIp(req)` (or an `ipAddress` string). `action` is typed `AuditAction`. Never put secrets, password/OTP values, tokens, custom-field values or key material in metadata. Don't call `prisma.auditLog.create` directly. |
| `apiKeys.ts` | Service API keys for the external audit API (Phase 4c). `EXTERNAL_API_ENABLED` (env kill switch, read once). Key = `oksec_` + 32 random bytes base64url; only the SHA-256 hex + last 4 chars are stored, plaintext returned once and never logged. `verifyStepUp` (TOTP, 6 digits, in-memory 90 s replay set, `API_KEY_STEPUP_FAILED` row on failure), `createKey` (Serializable tx: 3-active limit, active-name uniqueness, retry once on serialization failure), `regenerateKey`, `revokeKey` (idempotent), `listKeys`, `touchLastUsed` (≤1 write/min/key, fire-and-forget), `checkApiKeyExpiry` (cron). |
| `workspaceAccountSync.ts` | `syncWorkspaceAccountsToVault(triggeredByUserId)` — auto-provisions a vault `Account` for every active Google Workspace user (`googleWorkspace.ts`'s `listActiveWorkspaceUsers()`) who doesn't already have one. Create-only: matches on existing `Account.username` (any `platformType`, case-insensitive) and skips entirely on a match — never updates name/owner/notes on an existing entry. New accounts get `isGoogleSSO: true`/`secretRef: "SSO_ONLY"` (no real secret to store, tracks access to the person's own Workspace login) and `qaStatus: "APPROVED"` immediately. `ownerId` is the matching OrkaVault `User` by email if one exists, else the triggering admin (flagged in `notes` so it's findable/reassignable). Admin-triggered only via `POST /api/accounts/sync-workspace` — no cron. |
| `home.ts` | Home page data (Phase 9). `buildHome(user)`: next step (an approved grant not viewed yet and due within 24 h → oldest pending approval in scope → pending sign-ups → open Workspace alerts), most accessed (the caller's own `PASSWORD_REVEALED`/`OTP_REVEALED` rows, 90 days, grouped by account via the `[userId, action, timestamp]` index, only APPROVED accounts), the caller's current/past requests, coming up (7 days: my grant deadlines; staff: rotations in scope), scope counts, approval stats (30 days, from `AccessRequest.actionedBy/actionedAt/submittedAt`: my decisions + median time, scope received/approved/denied/by type/top 5 entries; ADMIN also per approver; never requester names), admin counts. `evaluateLoop(user)`: the weekly loop (Approvals cleared → Rotations current → Weak passwords fixed → Workspace alerts reviewed [ADMIN]); writes a `LoopProgress` row the first time a step is true in the week (Monday 00:00 UTC) so it never un-checks. MANAGER scope = managed Collections (same rule as `isAccountInManagerScope`); always the real role. |
| `staleApprovals.ts` | `expireStaleApprovals()` — deactivates any `AccessGrant` still unviewed (`firstRevealedAt: null`) past its 24h "must view by" deadline (`expiresAt`, set at approval time — see `accessRequests.ts` + `routes/accounts.ts`'s reveal/reveal-otp) and notifies the user (`ACCESS_APPROVAL_EXPIRED`) that they need to submit a new request. `AccessRequest.status` stays `APPROVED` (no separate expired status) — the frontend derives "expired, request again" from `hasGrant: false` while `status === APPROVED`. Driven by the `expireStaleApprovals` cron in `index.ts` (hourly). |

### Scripts (`src/scripts/`, run manually via `ts-node`, not imported by the app)

- `seedMockDirectory.ts` — seeds fake org-directory users for dev/demo.
- `clearTestUsers.ts` — wipes test accounts (and their audit rows). Refuses to run with `NODE_ENV=production`.
- `offboarding.ts` — one-off/manual run of the offboarding sweep (the same logic also runs automatically as a cron in `index.ts`).

Ad hoc one-off migration/admin scripts should not live at the `backend/`
root long-term — they tend to accumulate hardcoded connection strings and
never get cleaned up. If you need one, gitignore it immediately and delete
it once it's served its purpose.

### Cron jobs (in `index.ts`, run on startup)

- `checkOffboarding()` — every 24h. Auto-deactivates users past `endDate`, revokes their `AccessGrant`s, notifies admins.
- `checkRotationDue()` — every 24h. Notifies admins when a `RotationSchedule.nextDue` is within 7 days or overdue.
- `ingestWorkspaceActivity()` — every 30 min (`services/googleWorkspace.ts`). Polls Google Workspace login/OAuth-grant activity; no-ops until Workspace monitoring is configured.
- `syncConnectedApps()` — every 6h (`services/googleWorkspace.ts`). Syncs each active Workspace user's current connected third-party apps into `ConnectedApp`; no-ops until Workspace monitoring is configured.
- `syncWorkspaceDevices()` — every 6h (`services/googleWorkspace.ts`). Syncs the org-wide device inventory (Cloud Identity Devices API) into `WorkspaceDevice`; no-ops until Workspace monitoring is configured.
- `syncWorkspaceRecovery()` — every 6h (`services/googleWorkspace.ts`). Syncs each active Workspace account's admin-set `recoveryEmail`/`recoveryPhone` (Directory API) into `WorkspaceRecoveryInfo`; no-ops until Workspace monitoring is configured.
- `checkAuditRetention()` — every 24h (`services/auditBackup.ts`). Backs up + purges `AuditLog` rows past the retention window; no-ops until `AUDIT_LOG_RETENTION_DAYS` is set (Settings → Backups).
- `checkApiKeyExpiry()` — every 24h (`services/apiKeys.ts`). Notifies admins once per key (`ApiKey.expiryWarnedAt`) 7 days before it expires.
- `pruneOrkaAuthWebhookDeliveries()` — every 24h, **only with `ORKAAUTH_ENABLED`** (`services/orkaauthWebhook.ts`). Deletes processed webhook delivery ids older than 7 days.
- `expireStaleApprovals()` — every 1h (`services/staleApprovals.ts`). Deactivates approved-but-never-viewed `AccessGrant`s past their 24h deadline, forcing a fresh request.

## 3. Frontend (`frontend/`)

```
src/App.jsx                 Route table + role-gated <ProtectedRoute>. BrowserRouter on the web, HashRouter
                             under file:// (packaged Electron). Renders <ConsentBanner /> inside the router.
src/main.jsx                Vite/React entry: ThemeProvider + App (no app-wide GoogleOAuthProvider)
src/lib/
  api.js                    axios instance: attaches JWT, auto-refreshes on 401; on refresh failure redirects
                             to /login unless already on a public route (/login, /register, /signed-out,
                             /no-access, /legal/*). OrkaAuth on (Phase 11c, setOrkaAuthMode): no refresh call;
                             401 to /login?next=, 403 `orkaauth_no_access` to /no-access, 403 `step_up` to
                             /api/auth/orkaauth/stepup?next= (the user repeats the action). orkaAuthUrl()
  contentRegistry.js        Content keys + render hints (`page` for policies) + banner `fallback` text shown only
                             when the API is down. Mirrors backend src/config/contentRegistry.ts.
  content.jsx               ContentProvider (in App.jsx, fetches GET /content/current once per load),
                             useContent(key) (current item, registry fallback on error, null while loading),
                             useContentState() → {status, items, required, refreshContent}, formatVersion().
  consent.js                Optional-storage consent (`orka-consent` in localStorage, versioned by the required
                             COOKIES version via setConsentVersion(); the seeded v1 maps to CONSENT_VERSION = 1):
                             getConsent/setConsent/hasConsent/useConsent, grantSessionConsent (Google click =
                             consent for the session), openConsentSettings() (for the footer link), isDesktopApp()
  authContext.jsx            AuthProvider/useAuth — current user, login/logout. `useAuth().user`
                             is the *effective* user: MANAGER/ADMIN can pick a lower `viewAsRole`
                             (top-row role segment, sessionStorage-backed) and `user.role` follows it —
                             frontend nav/guards only, the API still enforces the real role.
                             `realUser`/`realRole`/`canPreview`/`viewAsRole`/`setViewAsRole` expose
                             the real identity + the switch. Reads GET /auth/mode once (Phase 11c):
                             `orkaAuth`, `portalUrl`, `signedOutPath`; a pending step-up restarts sign-in.
src/pages/                   One file per route (see table below)
src/pages/legal/             LegalLayout.jsx (title/version line/notice slot/TOC from the rendered h2[id]s/back/
                             print/theme; exports LegalDraftBanner), LegalPage.jsx (/legal/:page, current version),
                             LegalVersions.jsx (LegalVersionList, LegalVersionView: "Previous versions")
src/pages/vault/             /vault (Phase 8): VaultPage (state, data, API calls, pane layout), CatalogPane,
                             WorkspacePane, DashboardPane, Pane.jsx (DS pane markup + usePaneSizes), vaultUtils.js
                             (access state, clearance/direct-access checks, formatters). pages/Vault.jsx re-exports it.
src/pages/documentation/     Documentation section (Phase 4d): DocsHome, RestApiDocs, PoliciesIndex, PolicyDoc;
                             docsNav.js (DOC_POLICIES, shared with components/shell/nav.js)
src/components/              Shared UI: modals, tables, DashboardLayout.jsx, NotificationBell.jsx
src/components/shell/        The V2 shell (Phase 7): Sidebar, TopBar, nav.js (groups/items), crumbs.js (path
                             pill + useCrumbTail), IntegrationsFold, AboutPanel
src/components/kit/          OrkaKit parts as React components (Phase 6, see "The kit" below); import from
                             "components/kit" (index.js). iconMap.js is GENERATED by scripts/build-kit-icons.mjs
src/pages/KitGallery.jsx     /dev/kit gallery — dev builds only (route + lazy import behind import.meta.env.DEV)
src/assets/fonts/            Self-hosted Inter (InterVariable.woff2) + JetBrains Mono (latin/latin-ext woff2), OFL
                             licences beside them; @font-face in src/index.css. Never Google Fonts.
src/assets/brand/            orkavault.svg (app icon: Knowledge-green tile + Lucide `vault`, built from the DS
                             recipe), orkaos.svg, orca.png (the orca mark)
src/styles/orkaos-v2/        Vendored OrkaOS DS V2 files (tokens.css, orka-v2.css, icon-map.json) + VERSION.md. Never edit.
src/styles/orkavault.css     OrkaVault's own `ov-*` classes on V2 tokens, in blocks per area (shell, Vault, Home,
                             Manage pages, outer pages) + legal prose + print rules. No compat layer (Phase 11)
src/lib/vaultHealth.js       The headline number (R6): vaultHealth() = mean healthScore of the LOGIN entries the
                             viewer can see (null when none), + weakCount, rotationDueCount. Vault dashboard + Home.
src/lib/loop.js              Weekly loop on the client (Phase 9): useLoop() (GET /home/loop; refreshes on navigation,
                             NAV_BADGES_REFRESH_EVENT and publishLoop() from Home),
                             the once-a-week "Week complete" pop (localStorage `orka.loop.weekDone` = the week's date)
src/lib/appInfo.js           APP_NAME, APP_VERSION (package.json via Vite `define`), DS_VERSION, versionPill(),
                             ABOUT (the About panel text; a constant, not admin-editable content)
src/lib/orkaAuthLinks.js     orkaAuthLinks(portalUrl) → {home, password, mfa} portal URLs or null (Phase 11d). The
                             only place the portal's account paths are written; TopBar, Profile, Users, NoAccess use it.
src/lib/qr.js                Dependency-free local QR encoder (byte mode, ECC M, v1-40): qrMatrix(), qrSvgDataUrl().
                             Draws the MFA setup QR in Profile.jsx. Never send otpauth URIs to a remote QR service.
main.cjs, preload.cjs        Electron main process (desktop shell) — loads Vite dev server in dev, dist/ in prod.
                             sandbox: true; window.open denied except the Google sign-in popup; will-navigate
                             blocks non-app URLs (https/mailto go to the system browser). preload only exposes
                             `window.electron.isDesktop`. Permissions: notifications + clipboard write, app pages
                             only. **Web-URL mode (Phase 11c, for OrkaAuth):** a build with DESKTOP_WEB_URL gets
                             dist/desktop.json (vite.config.js `desktopModePlugin`) and loads that https URL
                             instead of dist/; the window may navigate/redirect only to it, the API origin and
                             DESKTOP_NAV_ORIGINS (OrkaAuth issuer + portal); the desktop CSP is enforced as a
                             header on the app's pages. A bad desktop.json stops startup (no silent fallback).
csp.config.js                CSP single source (buildCsp). vite.config.js's build plugin writes dist-csp/nginx-csp.conf
                             (Docker/nginx) and, for ELECTRON=true builds, a <meta> CSP; warns if the static copies in
                             firebase.json / vercel.json drift. Web delivery is Report-Only until Phase 9.
```

### Route → page → role

| Path | Page | Allowed roles |
|---|---|---|
| `/login`, `/register` | `Login.jsx`, `Register.jsx` | public. **OrkaAuth on (Phase 11c, from `GET /api/auth/mode` in `authContext`):** Login = one "Sign in with OrkaAuth" button, a full navigation to `/api/auth/orkaauth/login?next=`, only when pressed (never on page load); `/register` redirects to `/login`; a `file://` desktop build shows "use the browser / updated app" |
| `/signed-out` | `SignedOut.jsx` | public, OrkaAuth on only (else to `/login`). Where sign-out lands (`authContext` `signedOutPath`) and a failed sign-in (`?error=signin_failed`); "Sign in again" + portal link for Sign out everywhere. Never auto-starts sign-in |
| `/no-access` | `NoAccess.jsx` | public, OrkaAuth on only. Signed in to OrkaAuth without an OrkaVault role (backend callback, or `lib/api.js` on 403 `orkaauth_no_access`) |
| `/legal/:page` (`terms`, `privacy`, `cookies`, `notice`) | `legal/LegalPage.jsx` | public. Current published TERMS / PRIVACY (`#personal-vault` is linked from the vault wizard) / COOKIES (+ "Cookie settings" button) / NOTICE |
| `/legal/:page/versions` | `legal/LegalVersions.jsx` (`LegalVersionList`) | public (every published version: timestamp, re-acceptance vs minor, change note) |
| `/legal/:page/versions/:version` | `legal/LegalVersions.jsx` (`LegalVersionView`) | public (that exact text, "You're viewing the version from …") |
| `/dev/kit` | `KitGallery.jsx` | **dev builds only** (not registered in production builds), no auth, sample data only. Every kit part in every state + theme / Accessibility switches |
| `/` | redirect → `/home` | sign-in, registration and the policy/MFA gates all continue to `/`; a role-gated route the user can't open also redirects to `/home` |
| `/home` | `Home.jsx` | any authenticated user (Phase 9). Greeting + date/week kicker, Your next step (kit `NextStep`, the one filled button), Vault health dial + my tiles, Most accessed (tiles → `/vault?select=<id>`), My requests (current/past) and Coming up; MANAGER/ADMIN add Needs you, This week (`LoopCard`, `#loop`) and Your approvals (30 days; ADMIN: per-approver table); ADMIN adds the admin tiles. Data: `GET /api/home` + `GET /api/accounts` (for the dial) |
| `/vault` | `Vault.jsx` → `vault/VaultPage.jsx` | any authenticated user. `?q=` search, `?select=<id>` opens an entry, `?add=1` opens Add (ADMIN) |
| `/requests` | `Requests.jsx` | any authenticated user |
| `/profile` | `Profile.jsx` | any authenticated user. OrkaAuth on (Phase 11c/11d): no Security tab; the Profile tab's "Sign-in and security" card links to the portal (Change password, Two-factor authentication, Back to OrkaAuth); no department edit |
| `/docs` | `documentation/DocsHome.jsx` | any authenticated user (tiles: REST API for ADMIN, Policies, FAQs "Coming soon") |
| `/docs/api` | `documentation/RestApiDocs.jsx` | ADMIN. Other roles see "Admins only" (in-page check, no redirect); the real gate is `GET /api/docs/rest-api`. Base URL + Copy, disabled-API banner, TOC, Markdown body, searchable audit action catalog |
| `/docs/policies` | `documentation/PoliciesIndex.jsx` | any authenticated user (the 4 policies + current version) |
| `/docs/policies/:page` | `documentation/PolicyDoc.jsx` | any authenticated user. Same published text as `/legal/:page` (via `LegalDocument`), in the app layout |
| `/manage` | `ManageConsole.jsx` | ADMIN |
| `/approvals` | `Approvals.jsx` | MANAGER, ADMIN |
| `/my-collections` | `ManagerCollections.jsx` | MANAGER |
| `/directory` | `Directory.jsx` | ADMIN |
| `/users` | `Users.jsx` | ADMIN. OrkaAuth on (Phase 11c): a helper line "Sign-up and access requests are decided in OrkaAuth" linking to the portal's `/admin/approvals` (`orkaAuthLinks().approvals`, hidden without `portalUrl`; Phase 11f removed the in-app Sign-ups card and the sidebar badge); role select User/Manager only, an Admin target read-only; International access check; department read-only; no deactivate / bulk delete / restore (portal note) |
| `/collections` | `Collections.jsx` | ADMIN |
| `/audit` | `Audit.jsx` | ADMIN |
| `/workspace-activity` | `WorkspaceActivity.jsx` | ADMIN |
| `/health` | `Health.jsx` | ADMIN |
| `/settings` | `Settings.jsx` | ADMIN |

`DashboardLayout.jsx` wraps all authenticated routes in the **V2 floating
shell** (Phase 7), built from `src/components/shell/`. The markup is the
DS's own `K.shell()` (`.app` > `header.topnav` + `.appbody` >
`nav.sidenav` + `main.workarea`), so `orka-v2.css` lays it out: tinted
canvas with the fading grid, every surface a raised card, 12 px gaps.
Pages render inside `.ov-work-scroll` (fades over its last 14 px). Role
gating here is UX convenience only — the real enforcement is
`requireRole` server-side.

- `shell/TopBar.jsx`: the path pill (crumbs from `shell/crumbs.js`, a
  route→crumb map built on `shell/nav.js`; a page adds its open object with
  `useCrumbTail(label)`, e.g. Vault / <entry name>; hidden under 1000 px),
  the global search in the true window center (`#okSearch`, submits to
  `/vault?q=`), and one cluster: **role segment** User · Manager · Admin
  (only for real MANAGER/ADMIN; drives `viewAsRole`, replaces the old
  Vault/Manage toggle and the profile-menu "View as"), theme switch, bell
  (`NotificationBell.jsx`), profile oval → menu (name/email, Profile, Match
  system theme, Accessibility mode, Sign out). OrkaAuth on with a portal URL
  (Phase 11d): an "OrkaAuth account" group after Profile with Back to
  OrkaAuth, Change password, Two-factor authentication (kit `Menu` `href`
  link items, same tab, URLs from `lib/orkaAuthLinks.js`).
- `shell/Sidebar.jsx`: brand row (orca + Orka**Vault** + rail chevron),
  **Add** (ADMIN: "Add entry" → `/vault?add=1` opens AddEntryModal;
  others: "Request access" → Vault with the search focused), the groups,
  and the bottom: `shell/IntegrationsFold.jsx` (ADMIN, from `GET
  /api/integrations-status`), legal links, the About bar with the version
  pill (`shell/AboutPanel.jsx`, text in `lib/appInfo.js` `ABOUT`), and for
  MANAGER/ADMIN (previewed role) the weekly progress card above them (kit
  `LoopSlot`, `lib/loop.js`; click → `/home#loop`). No per-item green
  checks on the nav (built, then removed at the user's request: cluttered).
  A click
  on empty sidebar space folds it to the 72 px rail (localStorage
  `orka.nav.collapsed`); ≤ 700 px it is always the rail and opens over the
  page. Rail labels are `data-tip-collapsed` tooltips (`kit/Tooltip.jsx`).
- A role preview shows a "Previewing as …" notice at the top of the work area.

Sidebar groups (`shell/nav.js`, one list shared with the crumbs): each
folds from its mono kicker (localStorage `orka.nav.group.<id>`; a folded
group opens by itself when it holds the current page). **Workspace**
(Home; Vault; My requests for USER/MANAGER), **Manage**
(MANAGER/ADMIN: Approvals with a red count, My collections [MANAGER];
ADMIN: Manage console, Users & roles with a red count, Directory,
Collections, Health audit, Audit log, Workspace activity, Settings) and
**Documentation** (folded by default): REST API (ADMIN), Policies
(expandable: Terms / Privacy / Cookies / System Use Notice; open state in
`localStorage` `orka.nav.docsPolicies`, auto-open on a policy page; the
rail hides children and Policies links to the index), FAQs (greyed
"Coming soon", not a link). Items support `children` and
`disabled`/`comingSoon`.

`/vault` (`pages/vault/`, Phase 8) is the DS three-pane workspace: the
DS's own `.workspace` > `.pane[data-pane][data-size]` markup (`Pane.jsx`),
so `orka-v2.css` does the sizing. Each pane head has Thirds · Half · Full +
Collapse (a 44 px rail; click restores); sizes persist in localStorage
`ov.vault.panes`. ≤ 1060 px of work area the Dashboard is a slide-over
opened from the Workspace head; ≤ 660 px the panes sit behind `.pane-tabs`.
Catalog: search + Filters panel (chips with counts, sort) + list/gallery;
rows show the access status icon (`vaultUtils.accessState`). Workspace:
Access, the default tab for every role (all secrets in ONE
`.vault-protected` container holding the `useAccountReveal` `containerRef`)
/ Overview / Activity (ADMIN); the foot holds
the one filled action. Dashboard: Vault health dial (`lib/vaultHealth.js`),
stat tiles, Favorites, My recent requests.
`ManageConsole.jsx` (`/manage`) is **ADMIN-only reports** since Phase 10
(nav item and route guard are ADMIN; for Managers it was only links, and
`GET /api/directory` is ADMIN-only on the server). No nav tiles (the
sidebar has them). Stat tiles + Chart.js charts from `GET /api/directory`
(audit events per day, entry health, global vs domestic requests) and the
Connected Apps doughnut (`GET /api/workspace-activity/connected-apps/users`,
top 7 accounts + "Other") + top-5 leaderboard
(`GET /api/workspace-activity/connected-apps/top`). Chart colours are read
at runtime from the DS tokens (`--c1…c8`, success/warning/error), so dark and
Accessibility mode recolour them; charts animate on the first draw only.
Visiting it never triggers a live Google sync.

Manage pages (Phase 10) are DS "page apps" without a page header (the path
pill names the page): `.page.ov-mpage` > one right-aligned kit `FilterBar`
(or kit `Tabs` on Settings / Workspace activity) > floating `.ok-card`s
with kit `Table` ("Show all N"). Edits are kit `Popout`s (Users: wide, tabbed
Profile / Role & clearance / Collections / End date; Directory: the person
dossier; Collections: new/edit), destructive actions kit `Confirm`, notices
pop badges. Layout classes are in `orkavault.css` "Manage pages (Phase 10)".
Requests, Profile and Documentation (Phase 11) use the same `.page.ov-mpage`
layout: Requests = Current / Past cards (kit `Table`, `Status`); Profile =
kit `Tabs` Profile · Security (password, MFA, remembered devices) · Discord
(MANAGER/ADMIN) · My agreements, and only the MFA card until MFA is set up;
Documentation = `DocsArticle` (tools row, the article as one card, a quiet
"On this page" side card).

Pages outside the shell (Phase 11) sit on the same grid canvas
(`.ov-canvas`): `components/AuthFrame.jsx` (Login, Register: mark, one
centered raised card, legal links under it; also exports `PasswordField`),
`SystemUseNotice.jsx` (the policy gate: a full-page card, deliberately not a
Popout, so there's no Escape/scrim/X way out), `legal/LegalLayout.jsx`
(floating top row + article card + TOC card; print styles strip the frame),
and DashboardLayout's pre-MFA frame. `ConsentBanner.jsx` is a floating card
at the bottom.

Visual design system: **OrkaOS Design System V2** (redesign phases 5–11,
`plan/README.md` "Redesign"). The DS `dist/` files are vendored unedited in
`src/styles/orkaos-v2/` (version in its `VERSION.md` and
`appInfo.DS_VERSION`). `src/index.css` is only the entry: Tailwind →
`orkaos-v2/tokens.css` → `orkaos-v2/orka-v2.css` **in `layer(components)`**
(so Tailwind utilities still beat its element resets) →
`styles/orkavault.css` → `@config` + `@font-face`.
`orkavault.css` holds `--brand-ring` (orka-v2.css still uses it), the
shared `.scroll-area` and legal-prose rules, and one block per area
(shell, Vault, Home, Manage pages, outer pages), every class **`ov-*`** so
it never meets a DS name (`.app`, `.topnav`, `.iconbtn`, `.ok-*`…) or a
Tailwind utility name. All values are V2 tokens: no literal colours
outside `:root` except the print fallbacks. The pre-redesign compat layer
(`.btn`, `.card`, `.input`, `.modal`, `.health-tag`… and `a { color:
inherit }`) was deleted in Phase 11, so plain links are brand blue (DS
default); give a quiet link its own class (e.g. `.ov-legal-link`).
`tailwind.config.js` is the DS Tailwind preset translated to ESM
(`brand`, `ink`, `surface`, `line`, status, `family`, `series`, `orka`,
V2 font sizes/radii/shadows, all CSS variables). There is no `gray.*`
remap any more, so `gray-*`/`red-*` utilities would be Tailwind's own
literal colours: don't use them; build UI from the kit.

Theme and Accessibility mode are both in `src/lib/themeContext.jsx`.
`themeSetting` is `system`/`light`/`dark` (default light), stored in
localStorage `orka-theme`. The resolved `theme` sets `data-theme` plus the
`dark` class on `<html>`; Tailwind's `dark:` variant keys on
`[data-theme="dark"]`. `a11y` sets `data-a11y="on|off"` (localStorage
`orka-a11y`). When the user hasn't chosen, no attribute is set and
`tokens.css` turns it on under `prefers-contrast: more`. Both are in the
top row's profile menu (Match system theme, Accessibility mode); the theme
switch in the top cluster flips Light/Dark.

### The kit (`src/components/kit/`, Phase 6)

One file per OrkaKit part, named like `OrkaKit.*` (COMPONENTS.md numbers in
each file's header), rendering the DS's own `.ok-*` markup; behaviour is
React, `orka-v2.js` is never loaded (R2). Marks: `Icon` (icon-map key such
as `"ui.add"` / bare `"add"`, or a Lucide component), `ChipIcon`, `AppMark`,
`Status`, `Health`, `Heart`, `Avatar`, `Tag`. Controls: `Btn`, `IconBtn`
(label required), `Field` (validation on blur), `Check`, `Toggle`, `Seg`,
`Chips`, `FilterBar`, `SearchBox`. Catalog: `Row`/`RowList`, `Tile`,
`ShowAll`, `Facts`, `Table`. Overlays: `Popout`, `Confirm`, `Menu`
(`useOverlay.js` = focus trap + Escape + focus return + scroll lock).
States: `Loader`, `Skeleton`, `Empty`, `ErrorState`. Forms: `Head`, `Tabs`/
`TabPanel`, `Progress`, `BandForm` (+ `scoreBands`, `FormHead`, `FormFoot`).
Dashboard: `Dial`/`Ring`, `StatTile`/`StatTiles`/`Delta`/`Spark`,
`LoopRing`/`LoopCard`/`LoopSlot` (Mgr/Admin only, used since Phase 9),
`NextStep` (Home's "Your next step", DS `.ok-nextstep`). Shell parts come in Phase 7.

Conventions (mounted once in `App.jsx`):
- **Tooltips:** `data-tip="…"` on any element; `TooltipLayer` shows the DS
  tooltip (400 ms, hover + keyboard focus). **Never a native `title`.**
  Icon-only buttons also need `aria-label` (kit `IconBtn` does both).
- **Destructive confirms:** `const confirm = useConfirm(); if (!(await
  confirm({ verb, object, text, action? }))) return;` (`ConfirmProvider`),
  or `<Confirm open …>`. Names the object; the safe button has focus. Never
  `window.confirm`.
- **Notices:** `const pop = usePop(); pop("Saved")` / `{ kind: "info" |
  "failed" | "removed", onUndo }` (`PopProvider`). One at a time, 1.4 s;
  only `removed` gets Undo (4 s). Failures still show in place too. Pages
  move their inline "Saved" messages to `pop` (done everywhere as of Phase 11).

### Notable components

- `AddEntryModal.jsx` / `EditEntryModal.jsx` — create/edit an Account in a kit `Popout wide` + live `BandForm` (Phase 8), sections built by `EntryFormSections.jsx` (`buildEntrySections`, `generatePassword`).
- Vault pop-outs (`RequestModal`, `BulkImportModal`, `QrPendingModal`, `AdminQrModal`, `AccessHistoryModal`) are kit `Popout`s; `AccessHistoryModal.jsx` also exports `AccessHistoryList` (Workspace Activity tab).
- `BulkImportModal.jsx` — CSV bulk creation of Accounts via `POST /api/accounts/bulk-import`; client-generates the same template as `/templates/vault-entries-template.csv`.
- `QrUploadList.jsx` — shared per-row "pick a QR image, batch-save" list against `PATCH /api/accounts/bulk-qr`; used by both `BulkImportModal.jsx` (right after an import) and `QrPendingModal.jsx` (any time later).
- `QrPendingModal.jsx` — persistent view of every GOOGLE_WORKSPACE Account missing a QR (`platformType === GOOGLE_WORKSPACE && !isGoogleSSO && !hasTotpQr`, computed client-side from the already-loaded accounts list, not the bulk-import notes marker). Opened from the "QR codes pending (N)" button in the Vault Catalog pane head, ADMIN only, shown only when N > 0.
- `RevealPassword.jsx` / `RevealOtp.jsx` — the timed-reveal flow (90s single-view, computed TOTP code). `AdminQrModal.jsx` is the separate ADMIN-only view of the raw uploaded QR image (re-provisioning a device); everyone else only ever sees the rotating code from `RevealOtp.jsx`, never the QR/secret.
- `src/lib/useAccountReveal.js` — one reveal session per account (single `POST /accounts/:id/reveal`, screen/grant timers, click-outside auto-hide via `containerRef`) shared by `RevealPassword.jsx` (optional `reveal` prop; standalone otherwise, e.g. `ManagerCollections.jsx`) and `CustomFieldRow.jsx`, so password + custom fields cost one reveal/audit entry and one single-view window.
- `CustomFieldRow.jsx` — one custom field in the Vault Workspace's Access tab: label, fixed-length `••••••••`, Copy (copies without showing) and Eye (shows temporarily); disabled with a hint when the user has no grant / insufficient clearance.
- `src/lib/entryTypes.js` — per-type display info (`label`, lucide `icon`, `secretLabel`, `multiline`) + `EntryTypeIcon` / `isNote`. Used by `AddEntryModal.jsx` (Login / Secure Note toggle; notes hide username, rotation, SSO, password generator and QR, and use a textarea), `EditEntryModal.jsx` (type read-only), `RevealPassword.jsx` (`entryType` prop → multi-line note reveal), and the Vault panes (type chip on rows/tiles/favorites, Type filter chips; no health ring / Force rotation / username on notes; notes excluded from `lib/vaultHealth.js`).
- `CustomFieldsEditor.jsx` — add/remove/reorder custom fields in `AddEntryModal.jsx` / `EditEntryModal.jsx`; existing fields start blank ("Unchanged — type to replace") and send `value: null` to keep the stored value.
- `RequestModal.jsx` — submit an access request (VIEW_90S / TEMP_24H / ONGOING).
- `NotificationBell.jsx` — in-app notification UI (the bell's alerts list).
- `HealthPill.jsx` — a password-health label (WEAK/MEDIUM/STRONG/SSO) as a kit `Tag` with an icon.
- `AuthFrame.jsx` — the sign-in frame (grid canvas, mark, card, legal links) + `PasswordField` (show/hide inside the input). Login and Register.
- `settings/IntegrationsTab.jsx` — Settings → **Integrations** tab (ADMIN, Phase 4c). OrkaSecurity endpoint + Copy, kill-switch notice, key table (Name · `oksec_…last4` · Created/by · Expires · Last used · Status; Regenerate/Revoke on active rows, history toggle), Generate disabled at 3/3. Create/regenerate dialog asks for a TOTP code; the reveal step shows the plaintext once (local state only, cleared on close; Esc/backdrop disabled until "I've stored this key"). `Settings.jsx` also honours `?tab=<key>` (used by `API_KEY_ALERT` notifications).
- `ContentMarkdown.jsx` — the **only** renderer for admin-authored content (Phase 4b). `react-markdown` + `remark-gfm` + `rehype-slug`, `skipHtml`, images dropped, links: relative → router `Link`, `https:`/`mailto:` → external `rel="noopener noreferrer"`, anything else → plain text. `## Heading {#id}` sets a stable anchor; `[TBD: …]` is highlighted. `variant="page"` (blocks, wrapped in `.legal-body`) or `"inline"` (paragraphs as spans, links open in a new tab) for banners/labels. Never use `dangerouslySetInnerHTML` for this content.
- `legal/LegalDocument.jsx` — one policy's current published version (Phase 4d): `useContent` load, `VersionMeta` ("Previous versions" → public `/legal/:page/versions`), draft banner, COOKIES "Cookie settings" button, `ContentMarkdown` body. Render prop `({found, title, meta, notice, actions, bodyKey, body}) => …` so `LegalPage` wraps it in `LegalLayout` and `PolicyDoc` in `documentation/DocsArticle.jsx` (in-app article card + "On this page" side card + #hash scrolling).
- `ContentAdmin.jsx` — Settings → **Content** tab (ADMIN). List (Policies / Banners, current version, "Draft — not published" badge), editor (title + "Show DRAFT banner" for policies, Markdown textarea autosaving to the draft, live preview, warnings: stale base / missing anchors / `[TBD` / length, Discard draft), publish dialogs (policies: "Publish & require re-acceptance" — or re-acknowledgment / re-ask cookie consent — and "Publish minor fix" with a soft warning past 10 changed lines or a heading change; banners: "Publish"; each with a required change note and a line diff), and history (View, Compare two versions, Start draft from this version, accepted-by counts).
- `LineDiff.jsx` — line diff (`diff` package's `diffLines`) with collapsed unchanged runs, + `diffStats()`; used by `ContentAdmin.jsx`.
- `MyAgreements.jsx` — Profile → "My agreements": the user's accepted versions per policy (`GET /content/me/acceptances`), when and how (at registration / after an update), Current badge, "Minor updates since — view current", View → `/legal/:page/versions/:version`. Shown once MFA is set up.
- `ConsentBanner.jsx` — non-modal bottom bar (Accept / Reject optional / Manage) shown until a choice exists for the current consent version (the required COOKIES version, so "Publish & re-ask cookie consent" re-shows it), or when `openConsentSettings()` is called. Its explanatory text is `CONSENT_BANNER`. Not shown in the desktop app. While visible it sets `--consent-banner-h` on `<html>`; pages with the `.consent-safe` class (Login, Register, legal pages) pad their bottom by it.
- `LegalLinks.jsx` — Terms · Privacy · Cookies · "Cookie settings" (→ `openConsentSettings()`, hidden in the desktop app). Used in the Login/Register footers, the bottom of `shell/Sidebar.jsx` (hidden on the rail), `ConsentBanner.jsx` (without "Cookie settings") and the legal pages. Also exports `InlineLegalLink` (new tab on the web, in place in the desktop app, which denies `window.open` for app URLs), used by the Register Terms checkbox and `SystemUseNotice.jsx`.
- `SystemUseBanner.jsx` — short pre-auth AC-8 notice above the form on `Login.jsx` / `Register.jsx`; text is `NOTICE_BANNER`.
- `SystemUseNotice.jsx` — full-screen post-auth **policy gate**. `ProtectedRoute` (`App.jsx`) renders it instead of the app while `user.pendingAcceptances` is non-empty, **before** the MFA-setup redirect. Intro from `POLICY_UPDATED_BANNER`; one card per pending policy ("Our Privacy notice has changed", or just the title the first time), its date and "What changed: <changeNote>", "Read the updated policy" (`InlineLegalLink`); the NOTICE card shows the full notice text (AC-8). One checkbox per card; "Accept and continue" sends one `POST /auth/acknowledge` and `refreshUser()`; a 400 with `currentVersions` (admin published again mid-session) reloads content + user and re-asks. Sign out always available. `Register.jsx` has a required checkbox labelled by `REGISTER_TERMS_LABEL`: submit is disabled and `GoogleLogin` isn't mounted until it's checked, and it sends `acceptedVersions: {TERMS, PRIVACY}` (current versions).
- `GoogleAuthGate.jsx` — wraps only the `GoogleLogin` buttons on `Login.jsx` / `Register.jsx`; mounts `GoogleOAuthProvider` (loads accounts.google.com) only after `thirdPartyAuth` consent or a click on its first-party "Continue with Google" button. Shows an error in dev if `VITE_GOOGLE_CLIENT_ID` is unset.

## 4. Data model (`backend/prisma/schema.prisma`)

Core entities and how they relate:

- **User** — `role` (USER/MANAGER/ADMIN), `active`/`revoked` (approval + offboarding state), `managedCollections` (M2M → Collection, for managers), `discordUserId` (nullable, unique), `mfaEnabled` (boolean flag), `mfaSecret` (active TOTP secret, **encrypted at rest**, `services/mfaCrypto.ts`), `mfaPendingSecret` (encrypted the same way; from `/auth/mfa/setup`, moved into `mfaSecret` only when `/auth/mfa/enable` verifies a code), `mfaResetRequired` (admin-forced re-enrollment pending: signs in with the current factor, then held at MFA setup), `tokensValidAfter` (access/refresh tokens with `iat` before it are rejected: forced sign-out), and relation to `mfaDevices` list. `mfaSecret`/`mfaPendingSecret`/`passwordHash` never leave the server (`safeUser()` in `routes/users.ts`). `termsVersionAccepted`/`termsAcceptedAt` and `noticeVersionAcknowledged`/`noticeAcknowledgedAt` are **deprecated (Phase 4b)**: backfilled into `ContentAcceptance` by `seedContent()` and no longer read. Kept because dropping columns that hold data fails `prisma db push` on deploy; remove them in a separate, deliberate step.
- **ContentVersion** — one published version of a content key (`key` + `version` unique; `version` = ISO UTC publish timestamp). `title`, `body` (Markdown), `bodySha256`, `draftBanner`, `requiresReacceptance` (false = minor fix, always false for banners), `changeNote`, `publishedAt`, `publishedById` (SetNull). Immutable: no route updates or deletes it. `key` is validated against `config/contentRegistry.ts`, not a DB enum.
- **ContentDraft** — one per key (`key` is the id): `title`, `body`, `draftBanner`, `basedOn` (version the draft started from → "published since you started" warning), `updatedById`. Never exposed by a public or non-admin route.
- **ContentAcceptance** — every acceptance ever: `userId` (Cascade), `contentVersionId` (**Restrict**, so an accepted version can't be deleted), denormalized `key`, `acceptedAt`, `ipAddress`, `via` (`registration` / `gate`). Unique `[userId, contentVersionId]`, index `[userId, key, acceptedAt]`.
- **MfaDevice** — browser-registered device public key in JWK format, associated with a user to bypass MFA check via cryptographic signature.
- **AuthThrottle** — `@@id([scope, key])`; scope `IP` (key = client IP) or `MFA_USER` (key = userId): `failures` in the current window, `windowStartedAt`, `lockedUntil`, `strikes` (IP ladder step), `lastFailureAt`, `lastReason`. Written only by `services/authThrottle.ts`.
- **OrkaAuthWebhookDelivery** (Phase 11b) — `id` (OrkaAuth's delivery uuid, PK), `type`, `receivedAt` (indexed). The webhook replay store: a seen id answers 2xx and does nothing. Pruned after 7 days. Only written with `ORKAAUTH_ENABLED`.
- **UsedTotpCode** — `@@id([userId, codeHash])` + `expiresAt`: TOTP codes that already passed (SHA-256 of userId + code, never the code), refused until expiry. Swept hourly.
- **Account** — a credential entry. `secretRef` points into Secret Manager/KMS (§2); Postgres never holds the raw secret. Has `healthScore`/`healthLabel`, `refreshCycle`/`nextRotationDue`, `qaStatus` (new entries need QA approval), optional `collectionId`, optional `requiredClearance` (free-text tier, must match one of `User.clearanceLevel`'s values — see clearance note in §2). `customFieldsSecretRef` (nullable) points at the encrypted custom-field-values blob — never returned by any route. `entryType` (`EntryType` enum: `LOGIN` default, `SECURE_NOTE`) is separate from `platformType` (what shape vs where it's used); notes store `username: ""` and their body behind `secretRef`.
- **AccountCustomField** — label + `position` for one custom field on an Account (`onDelete: Cascade`). Values are not here — see `services/customFields.ts`.
- **AccessGrant** — an active grant of a User → Account, with optional `expiresAt` and `accessType`. `expiresAt` is set immediately on approval (a 24h "must view by" deadline) and `firstRevealedAt` (null until then) marks whether it's actually been viewed yet — see `services/accessRequests.ts`, `routes/accounts.ts`'s reveal/reveal-otp, and `services/staleApprovals.ts`.
- **AccessRequest** — a pending/approved/denied request for access (`requestType`: VIEW_90S / TEMP_24H / ONGOING).
- **AuditLog** — append-only action log. `seq` (Int, autoincrement, `@@index([seq])`, deliberately not `@unique`: `db push` won't add a unique constraint to an existing table without `--accept-data-loss`; distinct anyway since it comes from a sequence) is the external API's poll cursor. Also `@@index([userId, action, timestamp])` (Phase 9, Home's "Most accessed"). `userId` and `accountId` are both nullable with `onDelete: SetNull` (Phase 4c), so deleting a user or an Account never erases history; the `actorEmail`/`accountName` snapshots, stamped at write time by `services/audit.ts`, keep saying who and what. The two Account hard-delete paths backfill `accountName` on legacy rows before deleting. `@@index([timestamp])`. Action strings: `config/auditActions.ts`. **Scope (Phase 11g):** OrkaVault events plus Google Workspace activity only. OrkaAuth sign-in/sign-out, webhook deliveries and role-change refusals live in OrkaAuth's audit log (OrkaSecurity reads it through OrkaAuth's `audit:read` API); the `ORKAAUTH_*` actions left the catalog, and old rows show under "Other" with the raw action name. A `user.offboarded` webhook still writes `USER_DEACTIVATED` (`via: "orkaauth"`) because it revokes OrkaVault grants.
- **ApiKey** — service keys for the external audit API (Phase 4c). `name`, `keyHash` (SHA-256 hex, unique), `keyLast4`, `scopes` (`["audit:read"]`), `createdById`/`revokedById` (SetNull), `expiresAt` (null = never), `lastUsedAt`, `revokedAt`, `replacedById` (set by regenerate), `expiryWarnedAt`. Active = not revoked and not expired. Never deleted; revoked/expired rows are history. A key survives its creator being deactivated (org integration, not a personal credential).
- **RotationSchedule** — 1:1 with Account, drives the `checkRotationDue` cron.
- **Notification** — in-app notifications per user (see `NotifType` enum for all event kinds).
- **WorkspaceActivityEvent** — external feed, not OrkaVault's own action log (that's `AuditLog`). One row per Google Workspace login/OAuth-grant event, keyed by `userEmail` (join key back to `User.email`), with `flagged` marking whether it triggered a notification. Also carries `regionCode`/`subdivisionCode` (from Google's `networkInfo`, a top-level field on the Activity resource, not an event parameter) — approximate location of whatever made *that specific API call* (for an OAuth grant via third-party SSO, that can be the app's own server, not the end user), only populated when Google resolves it. Deliberately has no *stored* device field — see `WorkspaceDevice` below for why — but the `GET /api/workspace-activity` route attaches a computed, non-authoritative `inferredDevice` guess to login rows at read time (see that route's entry above). Populated by `services/googleWorkspace.ts`'s cron, surfaced at `GET /api/workspace-activity` / `/workspace-activity` (ADMIN). Phase 9 added `reviewedAt`/`reviewedById` (plain id, no relation; set by the Acknowledge endpoints) + `@@index([flagged, reviewedAt])`.
- **LoopProgress** — Phase 9 weekly loop: `userId` (Cascade), `weekStart` (`@db.Date`, Monday UTC), `step` (`APPROVALS`/`ROTATIONS`/`WEAK`/`ALERTS`), `doneAt`; unique `[userId, weekStart, step]`. Written by `services/home.ts` the first time a step is true that week; never updated or deleted by a route.
- **ConnectedApp** — current-state snapshot (not an event log) of a Workspace user's connected third-party OAuth apps, keyed by `userEmail` + `clientId` (unique together). Synced by `services/googleWorkspace.ts`'s `syncConnectedApps()` cron (upserts current grants, deletes rows for apps no longer connected), surfaced read-only at `GET /api/workspace-activity/connected-apps` / the "Connected Apps" tab on `/workspace-activity` (ADMIN).
- **WorkspaceDevice** — current-state snapshot (not an event log, and NOT correlated to `WorkspaceActivityEvent` rows — Google's Reports API login/token events carry no per-event device data at all) of devices associated with each Workspace user, keyed by `userEmail` + `deviceId` (unique together). Source is the Cloud Identity Devices API, a different API/credential requirement than the rest of `googleWorkspace.ts` (needs Endpoint Verification/GCPW/Drive for Desktop installed for desktops; mobile is usually automatic). Synced by `syncWorkspaceDevices()`, surfaced read-only at `GET /api/workspace-activity/devices` / the "Devices" tab on `/workspace-activity` (ADMIN).
- **WorkspaceRecoveryInfo** — current-state snapshot (not an event log), one row per active Workspace account keyed by `userEmail` (unique), of the **admin-set** `recoveryEmail`/`recoveryPhone` from the Directory API. Deliberately does not (and cannot) carry the recovery info a user sets for themselves at myaccount.google.com — Google stores that separately and exposes it through no admin API. Synced by `services/googleWorkspace.ts`'s `syncWorkspaceRecovery()` (upsert + delete-stale), surfaced read-only at `GET /api/workspace-activity/recovery` / the "Recovery" tab on `/workspace-activity` (ADMIN).
- **OrganizationPolicy** — key/value org-wide settings (`routes/policies.ts`).
- **Collection** — named group of Accounts; Managers are assigned Collections and can only act within them.
- **Department** — configurable list of department names (Settings → Departments tab, `routes/departments.ts`). `User.department` is a free-text `String`, not a relation to this table — it's just validated/populated against this list. Auto-seeded once on server startup (`seedDefaultDepartments()` in `index.ts`) from the legacy hardcoded list plus any distinct `User.department` values already in the DB — only fires while the table is empty, so it won't resurrect departments an admin has deliberately deleted.

Relations worth remembering: `Account.collection`, `Collection.managers`
(User M2M), everything else hangs off `User` or `Account` with
`onDelete: Cascade` — except `AuditLog` and `ApiKey`, which use `SetNull`.

## 5. Auth flow

JWT access token (8h) + refresh token (7d), issued in `routes/auth.ts`,
verified in `middleware/auth.ts`. **Cookie-only:** both tokens are httpOnly
cookies (`sameSite: "none"` + `secure` in production, `"lax"` in dev). No
token ever appears in a JSON body, localStorage, an `Authorization` header
or a URL. `requireAuth` **re-fetches the user from
the DB on every request** (never trusts the JWT's `active` claim) so an
admin deactivation takes effect immediately without waiting for token
expiry. Frontend axios instance (`lib/api.js`) auto-refreshes on a 401
(`POST /auth/refresh`, no body) and redirects to `/login` if refresh also
fails (except on public routes, so `/legal/*` stays readable logged out). Google OAuth login is a separate path (`POST /api/auth/google`)
alongside password login.

**Gates inside `requireAuth`, in order:**
1. **Policy acceptance.** `pendingAcceptances(user.id)` (`ContentAcceptance`-based: Terms, Privacy, System Use Notice not accepted at or after their required version) is computed once per request and attached as `req.pendingAcceptances`. While it's non-empty, only `/api/auth/me` and `/api/auth/acknowledge` are reachable. Everything else returns `403 {legalAcknowledgmentRequired: true, pendingAcceptances}`, and `lib/api.js` reloads the page on that response so the frontend gate shows (this is how open tabs reach the gate after a "require re-acceptance" publish). Cookie consent is client-side only, not part of this gate.
2. **MFA setup.** Users without MFA are limited to the MFA-setup allowlist.

Paths that authenticate a user without `requireAuth` must apply both gates themselves: the SSE stream in `misc.ts`, and `resolveActorByDiscordId` in `integrations.ts`, which also checks `active`.

**OrkaAuth sign-in (Phase 11b, `ORKAAUTH_ENABLED`, default off).** Off = everything above, unchanged; the only addition is the public `GET /api/auth/mode`. On = OrkaAuth (the suite's identity provider) is the only sign-in, failing closed: no fallback to the local login if its JWKS or token endpoint is down. The backend runs authorization code + PKCE (`routes/orkaauth.ts`); the browser holds only the httpOnly `oa_at` (access, ~10 min) and `oa_rt` (refresh, 12 h, rotates) cookies. `requireAuth` reads `oa_at`, refreshes with `oa_rt` when it is missing, expired or older than `tokensValidAfter`, then builds `req.user` from the DB row with role and clearance **from the verified token's groups** (`groupsToAccess`), re-mirroring them onto the row, and sets `req.orkaauth = {claims, accessToken}`. No MFA-setup gate (every token is `aal2`); the policy gate stays. A row with `active = false` gets 403 until a full sign-in through the callback. User ids are unchanged at cutover (OrkaAuth's import kept them), so `sub` = `User.id`. OrkaAuth's webhooks end sessions by moving `tokensValidAfter` (`services/orkaauthWebhook.ts`). Step-up for sensitive actions = the token's TOTP `amr` timestamp within 5 minutes, else 403 `{error: "step_up"}`. Env: `ORKAAUTH_ENABLED`, `ORKAAUTH_ISSUER`, `ORKAAUTH_BACKEND_URL` (optional), `ORKAAUTH_PORTAL_URL`, `ORKAAUTH_CLIENT_ID`, `ORKAAUTH_REDIRECT_URI`, `ORKAAUTH_WEBHOOK_SECRET`, plus `FRONTEND_URL` (where sign-in lands). Rollback = flag off; the local columns are still there and still read.

**Admin-editable content (Phase 4b) is a stored-XSS surface:** everyone, logged out too, renders admin-authored Markdown. The server stores Markdown only and never renders HTML; `ContentMarkdown.jsx` is the only renderer (no raw HTML, no images, link-scheme allowlist). Writes are `requireAuth` + `requireRole("ADMIN")` + CSRF + size-limited + audit-logged with the body hash. **Accepted risks:** (1) a compromised ADMIN account can publish misleading text and force a re-acceptance, mitigated by the immutable version history, the audit log and the hash; (2) a real change can be published as a "minor fix" (no re-prompt by design), mitigated by the Re-acceptance / Minor fix badge in the history, Compare, the audit row (`requiresReacceptance: false` + hash) and the dialog's soft warning.

**Two credential types never cross (Phase 4c).** User sessions are cookies checked by `requireAuth`; service API keys are `Authorization: Bearer oksec_…` checked by `requireApiKey` on `/api/external/v1/audit` only. A cookie gets nothing on the external API, and a key gets nothing on the app (it can't sign in, write, or reach another route). Minting a long-lived credential (creating or regenerating an API key) needs a **fresh TOTP step-up** with replay protection and a strict rate limit, and notifies every admin; revoking doesn't, so incident response stays fast. Any future long-lived credential follows the same rule.

**CSRF:** because production cookies are cross-site, every POST/PUT/PATCH/
DELETE must send `X-CSRF-Token` matching the httpOnly `csrfToken` cookie
(`middleware/csrf.ts`). `lib/api.js` fetches the token from
`GET /api/auth/csrf`, keeps it in memory, attaches it automatically, and
re-fetches once on a `403 {code: "CSRF_INVALID"}`. Exempt: the Discord
interactions webhook (signature-verified), `POST /api/csp-report`
(browser-sent, log-only) and, with `ORKAAUTH_ENABLED`, the OrkaAuth webhook
(HMAC-signed). New non-browser callers need an entry in
`EXEMPT_PATHS`.

**Headers / limits:** `helmet()` runs globally in `index.ts`, with
`crossOriginResourcePolicy: "cross-origin"` so the frontend can load
`/uploads` avatars. Rate limiters live in `middleware/rateLimit.ts` and
key on `trustedClientIp()` (`utils/reqValue.ts`: the right-most public
X-Forwarded-For entry), not `req.ip`, which `trust proxy: true` makes
client-forgeable.

## 6. Where to make common changes

- **New API endpoint**: add to the relevant `backend/src/routes/*.ts`, wire `requireAuth`/`requireRole`; update the route table in §2 here.
- **New Prisma model/field**: edit `backend/prisma/schema.prisma`, run `npm run prisma:migrate` (wraps `prisma migrate dev` — generates a reviewable migration file under `prisma/migrations/` and applies it to your local DB; `prisma:generate` alone is enough for client-only changes with no schema change) in `backend/`; update §4 here. Production applies migrations via `prisma migrate deploy`, run automatically by the `start` script — don't reach for `prisma:db` (`db push`) for anything meant to ship; it doesn't produce a migration file, so there's nothing for `migrate deploy` to apply on the next deploy. It's kept only as a manual escape hatch.
- **New frontend page**: add to `frontend/src/pages/`, register in `App.jsx`'s `<Routes>`, add an item to `components/shell/nav.js` if it needs nav (that also gives it its path-pill crumbs); update the route table in §3 here.
- **New or changed UI part**: build it in `frontend/src/components/kit/` first (one file, export it from `index.js`, add it to `/dev/kit`), tokens only, no literal colours; then use it on the page (ADOPTION Path A rule 4). New DS icon: add the key to the DS icon map, re-copy `icon-map.json`, run `node scripts/build-kit-icons.mjs` in `frontend/`.
- **Secret handling changes**: `backend/src/services/secretManager.ts` (storage) and `kms.ts` (encryption) — never add a raw-password column to Prisma models.
- **Notification/email changes**: `backend/src/services/notifications.ts`; new event types need a `NotifType` enum entry in `schema.prisma`.
- **Change legal/banner text**: Settings → Content (no code change, no deploy, no desktop rebuild). Edits are drafts; the button publishes. Policies: "Publish & require re-acceptance" for real changes, "Publish minor fix" for typos/formatting/links. Never hardcode new legal or notice text in JSX.
- **Add a new editable banner**: a row in `backend/src/config/contentRegistry.ts` + `frontend/src/lib/contentRegistry.js` (with a `fallback`), a seed file `backend/src/config/content-seed/<KEY>.md`, and render it with `useContent(key)` + `<ContentMarkdown variant="inline">`. No schema change. UI chrome (buttons, form labels, errors) stays in code.
- **New audit action**: add it to `backend/src/config/auditActions.ts` (name, category, description, metadata) first; `tsc` rejects an uncatalogued action, and the REST API docs page picks it up automatically.
- **New external API behaviour**: update `backend/src/apiDocs/rest-api.md` and its Changelog in the same change.
- **Anything that changes what's stored about users** (new User/related field, new integration that receives data, new cookie or browser-storage key, retention change): tell the admin the Privacy notice and/or Cookie notice need updating in Settings → Content (a "require re-acceptance" publish for Privacy). If a heading other screens link to is renamed, keep its `{#id}`.
