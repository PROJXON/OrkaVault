# Remove in-app sign-up approvals (Phase 11f)
Date: 2026-12-14

## Why
Sign-ups and access requests for every suite app are now decided in the
OrkaAuth console (OrkaAuth phases 39a–39c); approval grants `OrkaVault-User`
there. OrkaAuth 39c already retired the `signup:approve` key, so OrkaVault's
Sign-ups card had nothing left to call. Plan:
`plan/phase-11f-remove-signup-approvals.md`.

## Changed (no schema change)
- Deleted `backend/src/services/orkaauthSignups.ts` and
  `frontend/src/components/SignupsCard.jsx`.
- `routes/users.ts`: removed `GET /signups`, `POST /signups/:id/approve|decline`
  and the import. `GET /pending-count` with OrkaAuth on now returns
  `{count: 0}` (it used to count OrkaAuth sign-ups). Legacy flag-off
  `PATCH /:id/approve|decline` untouched.
- `config/orkaauth.ts`: dropped `signupKey` (`ORKAAUTH_SIGNUP_KEY`) and
  `externalApiUrl` (only the deleted service used it). `.env.example` line
  removed.
- `services/home.ts`: no `signups` next step; with OrkaAuth on,
  `admin.pendingUsers` is 0.
- `config/auditActions.ts`: `SIGNUP_APPROVED` / `SIGNUP_DECLINED` kept (old
  rows exist) and marked "no longer written". `apiDocs/rest-api.md`
  changelog entry added.
- Frontend: `Home.jsx` drops the `signups` step; `Sidebar.jsx` skips the
  Users badge count when OrkaAuth is on; `Users.jsx` shows one helper line
  "Sign-up and access requests are decided in OrkaAuth" with a link to the
  portal's `/admin/approvals` (new `approvals` entry in `lib/orkaAuthLinks.js`,
  hidden when `portalUrl` is unset).
- `ARCHITECTURE.md`, `DEVHELP.md`: routes, service, page and env var updated.

## Judgment calls
- Flag-off (local sign-in rollback) keeps its registration approvals and the
  Users badge and the Home "registrations to approve" item; only the next-step
  card kind `signups` is gone everywhere, as the plan says.
- The link goes to the console's Approvals page, not the console home, since
  that's where sign-up and access requests are decided.
- `/integrations-status` never reported the sign-up key, so nothing to drop.

## Verified
- `tsc --noEmit` (backend): clean.
- grep: no `signup:approve`, `ORKAAUTH_SIGNUP_KEY`, `orkaauthSignups`,
  `SignupsCard` or `/users/signups` left in backend/src, frontend/src,
  `.env.example`, ARCHITECTURE.md, DEVHELP.md, README.md.
- Left for the user: check the Users page on Windows (helper line and link),
  remove `ORKAAUTH_SIGNUP_KEY` from Render after deploying, then tell OrkaAuth
  39c it can proceed (39c is already marked Done there).
