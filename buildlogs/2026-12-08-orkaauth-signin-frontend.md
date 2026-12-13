# OrkaAuth sign-in, frontend and desktop (Phase 11c)
Date: 2026-12-08

## Why
Phase 11b moved sign-in to OrkaAuth in the backend, behind
`ORKAAUTH_ENABLED`. This phase is the browser and desktop half: the screens
follow the flag, and the desktop app can sign in through OrkaAuth at all.
Contract: the top of `plan/phase-11c-orkaauth-signin-frontend.md` and
OrkaAuth `src/integration/GUIDE.md` §2, §8, §9.

## Decision: desktop app (asked first, per the plan)
The user chose the most secure option; that is (a): with OrkaAuth, the
desktop shell loads OrkaVault's https web URL instead of its bundled
`file://` pages. Why it beats (b), a system-browser sign-in handed back
through a custom `orkavault://` protocol:
- On Windows any program can register the same protocol and catch the
  hand-back; (b) needs an extra one-time code exchange and backend work to
  be safe. (a) has no new hand-off: the same PKCE-in-the-backend flow,
  exact-match redirect URIs and httpOnly cookies as the browser.
- The window stays sandboxed (contextIsolation, no Node, preload exposes one
  boolean), and (a) adds hardening the bundled mode didn't need (below).
- Trade-off accepted: the OrkaAuth password and TOTP are typed inside the
  OrkaVault window rather than the system browser. It's a first-party app,
  and the window can only show the listed origins.

## What changed
Frontend (all flag-driven; flag off = today's screens):
- `lib/api.js`: `setOrkaAuthMode` / `isOrkaAuthMode`, `orkaAuthUrl(action,
  next)`, `currentRoute` / `goToRoute` / `isPublicRoute` (shared with the old
  path). Flag on: no `/auth/refresh` call; 401 → `/login?next=`; 403
  `orkaauth_no_access` → `/no-access`; 403 `step_up` →
  `/api/auth/orkaauth/stepup?next=<current route>` (no auto-replay).
  Redirects never fire on a public route, so `/no-access` and
  `/signed-out` can't loop.
- `lib/authContext.jsx`: reads `GET /auth/mode` once before `/auth/me`;
  `stepUpPending` → straight to `/api/auth/orkaauth/login`. New
  `orkaAuth`, `portalUrl`, `signedOutPath`.
- `pages/Login.jsx`: the old page is `ClassicLogin`; `OrkaAuthSignIn` shows
  the "Sign in with OrkaAuth" button and starts sign-in only when it's
  pressed. A `file://` build shows "open OrkaVault in your browser" instead.
- `pages/SignedOut.jsx`, `pages/NoAccess.jsx` (new, public routes in
  `App.jsx`; both redirect to `/login` with the flag off). Sign-out from
  TopBar and the policy gate goes to `signedOutPath`.
- `App.jsx`: `/register` → `/login` with the flag on; `ProtectedRoute`
  passes `from` so sign-in returns to the page.
- `pages/Profile.jsx`: Security tab = portal links (`/account/password`,
  `/account/mfa`); no MFA devices call; no self department edit.
- `pages/Settings.jsx`: "Require new MFA for everyone" hidden.
- `components/settings/IntegrationsTab.jsx`: no code field, no `mfaCode`;
  a note explains the step-up trip.
- `pages/Users.jsx`: role select User/Manager (Admin target read-only),
  International access check, department read-only (not sent), no
  deactivate / bulk delete / restore, a portal note; `components/
  SignupsCard.jsx` (new) for OrkaAuth sign-ups.

Desktop:
- `vite.config.js` `desktopModePlugin`: an `ELECTRON=true` build with
  `DESKTOP_WEB_URL` writes `dist/desktop.json` {webUrl, navOrigins (API
  origin + `DESKTOP_NAV_ORIGINS`), csp}. Non-https values fail the build
  (http only for localhost).
- `main.cjs`: loads the web URL when desktop.json exists (dev: from env);
  a broken one stops startup with a dialog (no fallback). `will-navigate`
  and new `will-redirect` allow only the app, API and listed origins;
  `will-attach-webview` blocked; permission handlers allow only
  notifications and clipboard write, only for app pages (Electron allowed
  everything before, in both modes); the desktop CSP is enforced as a
  response header on the app's pages; `webSecurity` stays on in web mode.

Docs: `ARCHITECTURE.md` (§3 lib, Electron, route table), `DEVHELP.md`
(desktop build commands).

## Follow-up: sign-out never fails silently (2026-12-08)
`authContext.logout()` used to swallow a failed `POST /auth/logout` and
show the user as signed out while the server's cookies stayed, so the next
visit walked straight back in. It now throws; TopBar pops "Couldn't sign you
out" and the policy gate shows an error, both staying put. The flag-off
"Require new MFA" flow ignores the failure on purpose (the server already
ended every session there).

## Follow-up: sign-in card logo (2026-12-08)
The user pointed out the sign-in card showed the green OrkaVault app tile;
it should be the OrkaOS mark with "OrkaVault" in bold. `AuthFrame.jsx` now
renders the sidebar's brand row (`brand-mark` + orca `AppMark` +
`brand-name` "Orka"/"Vault"); `.brand-mark.ov-auth-brand` drops the DS's
44 px rail-button padding. Applies to every outer page using AuthFrame.

## Deviations from the plan
- **No automatic sign-in start (user decision, 2026-12-08).** The plan
  (GUIDE §2 "Launch from My apps") started sign-in as soon as a visitor had
  no session. The user wants a button first, so `/login` waits for the
  click. Effect: the My apps tile lands on the button instead of ending
  signed in. The first version's loop guard (`lib/orkaAuthFlow.js`) was
  removed with it. The one automatic restart left is after a step-up at
  the portal (`stepUpPending`), which the user started themselves.
- **Sign-ups live on the Users page only**, not Approvals: the sidebar badge
  that counts them (`/users/pending-count`) is the Users badge, and
  Approvals is access requests.
- **Deactivated users show "Managed in OrkaAuth"** instead of Restore: the
  local restore would contradict OrkaAuth's status.
- **The 403 messages from the backend are shown as sent** (they're already
  the fixed texts; no second mapping in the frontend).
- Login waits for the mode before drawing anything (a loader), so the old
  form never flashes with the flag on.

## Open points (for the user)
- `preload.cjs` also runs on the OrkaAuth pages in web mode; it exposes
  only `isDesktop: true`, so nothing to protect, but noted.
- The Settings "Sign-in blocks" card stays; with the flag on it only
  covers the absent local routes.
- `routes/users.ts` `PATCH /:id/profile` logs the whole request body
  (`PROFILE UPDATE BODY`), pre-existing. No secrets in it, but it is
  personal data in logs; worth removing.
- Local `/:id/approve|decline` registrations still show if any exist.

## Verified (sandbox)
- Scratch checker (TypeScript parser): every changed file parses; every
  relative import resolves to a real export; every icon key exists in
  `kit/iconMap.js`. `main.cjs` and `vite.config.js` parse.
- Not run here: Vite (Windows-only native binding), Electron, the build
  plugin. The user checks on Windows: flag off = today's screens; flag on =
  the button, `/signed-out` and `/no-access`. Real sign-in and the desktop
  web mode end to end: OrkaAuth's phase 35 rehearsal.
