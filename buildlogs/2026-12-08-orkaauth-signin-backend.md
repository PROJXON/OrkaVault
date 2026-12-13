# OrkaAuth sign-in, backend (Phase 11b)
Date: 2026-12-08

## Why
OrkaVault moves its sign-in to OrkaAuth, the suite's identity provider
(OrkaAuth phases 34–35). The backend half is built behind a flag so it can
ship with the flag off, be rehearsed end to end, and be rolled back by
turning the flag off. Contract: OrkaAuth `src/integration/GUIDE.md`; code
ported from its `reference-app/` (token.js, session.js, oauth.js,
webhooks.js, roles.js).

## Design
- **`ORKAAUTH_ENABLED` (default off).** Off = today's login. The only
  reachable addition is the public `GET /api/auth/mode` → `{orkaauth: false}`.
  Every other new route is mounted / registered only with the flag on; the
  CSRF exemption and the webhook raw-body parser too. jose (ESM-only) is
  loaded lazily, so flag-off never loads it.
- **On = OrkaAuth only, fail closed.** No fallback to the local login.
  Authorization code + PKCE S256 run by the backend; the browser holds only
  httpOnly cookies `oa_at` / `oa_rt` (`__Host-` when Secure) built from
  `authCookieOptions()`.
- **`sub` = `User.id`** (OrkaAuth's import kept the ids). The callback finds
  the row by id or creates it (name = email). Role, clearance, international
  access and department come from the verified token's groups on every
  request and are mirrored onto the row so existing queries keep working;
  `req.user` never reads them from the row.
- **Sessions end through `tokensValidAfter`**, the forced-sign-out mechanism
  that already existed: OrkaAuth webhooks move it, `requireAuth` then
  refreshes, and the refresh fails if OrkaAuth ended the session.
- **Status is OrkaAuth's.** Only the sign-in callback sets `active = true`;
  a request never reactivates a row, so a webhook disable (or the local
  offboarding cron) holds until a full sign-in.

## What changed
- `config/orkaauth.ts` (new): flag, config loader (missing required value =
  startup error naming it; `whsec_` and redirect URI shape checked),
  `absentWhenOrkaAuth` router guard (Express's own 404 via `next("router")`).
- `services/orkaauthToken.ts` (new): access/ID token checks, `hasFreshTotp`,
  `groupsToAccess` (+ `departmentGroup`, the import script's PascalCase).
- `services/orkaauthSession.ts` (new): cookies, token endpoint, refresh with
  rotation (concurrent refreshes share one exchange for 10 s), user mirror
  (`syncUserFromClaims`), `resolveOrkaAuthSession`.
- `routes/orkaauth.ts` (new, `/api/auth/orkaauth`): `/login`, `/callback`,
  `/logout`, `/stepup`; `orkaAuthSignInLimiter` (120/15 min per IP).
- `middleware/auth.ts`: `requireAuth` branches to `requireOrkaAuthSession`
  with the flag on (the flag-off path is untouched); `req.orkaauth`.
- `routes/auth.ts`: `GET /mode`; `/register`, `/login`, `/refresh`,
  `/google`, `/mfa/*` absent with the flag on; `/logout` also clears the
  OrkaAuth cookies.
- `routes/profile.ts`: `/password` absent; `/me` reports `mfaEnabled: true`;
  self-edit of `department` ignored (flag on).
- `routes/users.ts` (flag on): `/mfa/*` absent; role, clearance and
  international edits through OrkaAuth's admin API
  (`services/orkaauthRoles.ts`, new); department edit 409; deactivate /
  bulk-deactivate 409 with the portal URL; `GET /signups`,
  `POST /signups/:id/approve|decline` (`services/orkaauthSignups.ts`, new);
  `/pending-count` counts OrkaAuth sign-ups.
- `routes/apiKeys.ts`: step-up = token TOTP within 5 min, else 403
  `{error: "step_up"}` (flag on).
- `routes/misc.ts`: the SSE stream uses the same session check (flag on);
  stream setup moved into `openStream()` (same code for both paths).
- `routes/integrations.ts`: Discord resolver skips `hasCurrentMfa` with the
  flag on; `POST /orkaauth/webhook` (`services/orkaauthWebhook.ts`, new).
- `services/sseHub.ts`: `disconnectUser`.
- `prisma/schema.prisma`: model `OrkaAuthWebhookDelivery` (additive; run
  `npm run prisma:db`). Daily prune in `index.ts` (flag on).
- `config/auditActions.ts`: `ORKAAUTH_SIGNIN_SUCCESS`, `_SIGNIN_REFUSED`,
  `_SIGNOUT`, `_WEBHOOK_APPLIED`, `_WEBHOOK_REJECTED`,
  `ORKAAUTH_ROLE_CHANGE_REFUSED`, `SIGNUP_APPROVED`, `SIGNUP_DECLINED`;
  `USER_ROLE_CHANGED.via`, `API_KEY_STEPUP_FAILED` reason
  `STEP_UP_REQUIRED` (ignored by IP blocking in `authThrottle.ts`).
- `jose` 6.2.19 (exact) in `backend/package.json`.
- Docs: `ARCHITECTURE.md` (§2 tree, route map, services, cron, model, §5),
  `rest-api.md` Changelog, `DEVHELP.md` local env block, `.env.example`.

## Deviations from the plan
- **Department edits are refused, not sent to OrkaAuth.** `Org-` groups are
  org groups; OrkaAuth's own tests show an app token gets 403 on them. The
  route answers 409 `orkaauth_managed` ("change it in OrkaAuth / OrkaHR").
- **Redirect URI locally**: the plan said `localhost:5173` via the Vite
  proxy. Vite here runs on 3000, which OrkaAuth's local portal also uses.
  DEVHELP uses `http://localhost:5001/api/auth/orkaauth/callback` (cookies
  are host-scoped, so the app on any localhost port sees them).
- **`stepUpPending` in `/api/auth/mode`**: the step-up cookie lives on the
  API's domain, invisible to the frontend, so the mode endpoint reports it.
  `/login` reads `next` from it.
- **Callback failures redirect** to the frontend's `/signed-out?error=
  signin_failed` / `/no-access` instead of the reference app's text pages.
- **Role changes cut the target's token** (`tokensValidAfter`, rounded down,
  never moved backwards) so the change applies at their next request.

## Follow-up: sign-out ends everything, session checked per request (2026-12-08)
The user found two holes in local testing:
1. "Sign out of OrkaVault, press Sign in with OrkaAuth" went straight back
   in with no password or code: deleting OrkaVault's cookies left the
   OrkaAuth portal session alive, and OrkaAuth signs people in silently
   from it (single sign-on; OrkaVault is first party; its sign-in server
   ignores `prompt=login` / `max_age`).
2. After signing out of the OrkaAuth portal, OrkaVault stayed signed in:
   the portal's "Sign out" was `scope: "local"` (portal session only), and
   even "Sign out everywhere" reached OrkaVault only by webhook (never
   locally) or after the 10-minute token lifetime.

Owner decisions: sign-out ends every session everywhere; OrkaVault checks
the session with OrkaAuth on every request.

First attempt, removed: a callback check that the token's TOTP `amr`
timestamp was newer than the start of the sign-in, which sent the user to
the portal step-up for a fresh code. It was removed because ending every
session on sign-out fixes the root cause. (I first believed OrkaAuth
stamps that timestamp with the code-exchange time; its token hook actually
uses the portal session's real last TOTP time. Confirming that with a real
token is in OrkaAuth's plans/phase-35b-signout-session-hardening.) The
`REAUTH_REQUIRED` reason went with it.

OrkaVault:
- `services/orkaauthSession.ts`: `sessionAlive(token)` = OrkaAuth
  `GET <admin API>/session` (200 alive, 401/403 ended, else unknown).
  `resolveOrkaAuthSession` runs it on every accepted session: ended =
  cookies cleared + 401; unknown = 503 `orkaauth_unavailable` (fail closed).
  `endOrkaAuthSessions(token)` = `POST <admin API>/session/end`.
- `routes/orkaauth.ts` `orkaAuthSignOut` (also `/api/auth/logout`): ends
  every OrkaAuth session first, then deletes the cookies. OrkaAuth
  unreachable = cookies still deleted, 502 `orkaauth_signout_incomplete`
  with a message to sign out in the portal too. `ORKAAUTH_SIGNOUT` metadata
  `everywhere`.
- `routes/misc.ts`: the notification stream re-checks the session every
  15 s and closes once it has ended.
- Frontend: sign-out failure is never silent (`authContext`, TopBar,
  policy gate); the incomplete case signs out locally and shows the
  warning. `/signed-out` says OrkaAuth and all apps are signed out too.

OrkaAuth (`/media/sf_PortableGit/OrkaAuth`, not committed):
- `functions/admin/index.ts`: `GET /session` (liveness, any signed-in
  user, app or portal token; `loadCaller` already refuses ended sessions,
  inactive and banned accounts) and `POST /session/end` (`users.ts`
  `signOutSelf`: `admin_end_sessions(caller)` + audit
  `user.signed_out_everywhere`, which queues the webhook to every app).
- `portal/app/actions.ts` + `page.tsx`: "Sign out" is now global with the
  `user.signed_out_everywhere` event; the separate "Sign out everywhere"
  button is gone (same thing now).
- `integration/GUIDE.md` §3 (per-request liveness) and §9 (sign-out means
  everywhere, how, and a required pre-launch test).

Also fixed in OrkaAuth: signing in during an app's sign-in ended on "This
sign-in has expired" (the consent page approved while rendering and was
rendered twice). See OrkaAuth `buildlogs/2026-12-08-signout-everywhere-session-check.md`.

Verified: OrkaVault `tsc --noEmit`; OrkaAuth portal `tsc --noEmit`. Deno is
not installed here, so the admin function wasn't type-checked (two small
routes on existing helpers). End to end needs the user's local stack.

## Open points (not built, for the user)
- A token with only trusted `Org-` groups and no OrkaVault role group is
  "no access" (plan rule). If OrkaVault later trusts org groups as plain
  users, change `groupsToAccess`.
- Approving an access request with "international access" still sets the
  local `internationalAccess` column; with the flag on it is overwritten
  from the token at the requester's next request. That approval should grant
  `OrkaVault-International` through OrkaAuth, but managers can't call the
  admin API (only app admins can).
- Discord actions read the mirrored role, which is as fresh as the person's
  last web request.
- The local `/:id/approve|decline` (old pending registrations) stay; with
  the flag on nobody new lands there.
- Render's Node must support `require()` of ES modules (Node ≥ 20.19 /
  22.12) for jose with the flag on. Not needed with the flag off.

## Verified (sandbox, no DB)
- `tsc --noEmit` passes.
- Temporary script (deleted): token checks against a local JWKS (valid,
  `aud` = authenticated / array, aal1, wrong client, empty groups, HS256,
  foreign key, ID-token nonce), group mapping, webhook HMAC / tamper / old
  timestamp, `safeNext`: 25/25 pass.
- Flag off: `/api/auth/mode` → `{"orkaauth":false}`; `/api/auth/orkaauth/*`,
  `/api/users/signups` → 404; old routes unchanged.
- Flag on: `/login` 303 to authorize with S256/state/nonce; `/callback`
  without state → `/signed-out?error=signin_failed`; `/stepup` 303 to the
  portal; unsigned webhook 401; `/api/auth/login|register|mfa/verify`,
  `/api/profile/password`, `/api/users/mfa/*` → 404 (with a CSRF token);
  half-set config refuses to start.
- End to end (real tokens, DB, webhooks): OrkaAuth's phase 35 rehearsal.
