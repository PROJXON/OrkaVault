# OrkaAuth account links (Phase 11d)
Date: 2026-12-11

## Why
With OrkaAuth on, users found no way back to OrkaAuth and no password or MFA
settings in OrkaVault (`NEW.md`). The Profile Security tab already linked to
the portal, but it was buried. Password and MFA stay in OrkaAuth; OrkaVault
now links to them where people look: the avatar menu and the first Profile
tab. Plan: `plan/completed/phase-11d-orkaauth-account-links.md`.
User confirmed the Windows checks 2026-12-11.

## Changed (frontend only, no backend, no schema)
- `src/lib/orkaAuthLinks.js` (new): `orkaAuthLinks(portalUrl)` →
  `{home, password, mfa}` or null (missing or non-http(s) URL, trailing
  slash stripped). The only place the portal's account paths are written.
- `components/kit/Menu.jsx`: items with `href` render as
  `<a role="menuitem">` (real links); `external: true` adds a trailing
  external-link icon; `{ heading }` is a non-focusable group label.
- `components/shell/TopBar.jsx`: flag on with a portal URL → an "OrkaAuth
  account" group after Profile: Back to OrkaAuth, Change password,
  Two-factor authentication. Same-tab links.
- `pages/Profile.jsx`: "Sign-in and security" card on the Profile tab
  (helper text: managed by OrkaAuth, applies to every Orka app; Change
  password, Two-factor authentication, Back to OrkaAuth). The Security tab
  is dropped when the flag is on (it would only repeat the card). Flag off:
  unchanged.
- `pages/Users.jsx`, `pages/NoAccess.jsx`: their "Open/Back to OrkaAuth"
  links use the helper.
- `styles/orkavault.css`: `.ov-menu-heading`, `.ov-link-actions` (V2 tokens).
- `ARCHITECTURE.md`: lib list, `/profile` row, TopBar menu notes.
- OrkaAuth repo: `src/integration/GUIDE.md` step 13 "Account links in your
  app", Don'ts line, migration checklist item 7; `ref/StartingPoint.md` §12
  item 13; `ref/decisions.md` line; buildlog
  `2026-12-11-guide-account-links.md`.

## Judgment calls
- Same-tab links (the plan's default; logged 2026-12-11 in `plan/README.md`).
- Profile with the flag on and no portal URL shows "The OrkaAuth address
  isn't configured. Ask an admin." instead of an empty card. The menu
  hides the group entirely.
- Menu link items don't respond to Space (native link behaviour: Enter
  follows them).
- Electron: no change. Same-window navigation to the portal is already
  allowed via `desktop.json` `navOrigins` (11c); `main.cjs` untouched.
- GUIDE section is §13 after the Don'ts, so OrkaVault's existing "GUIDE §12"
  comment (`orkaauthSession.ts`) stays correct.

## Verified
- grep: `/account/password` and `/account/mfa` appear only in
  `lib/orkaAuthLinks.js`.
- No browser or Vite run in the sandbox (esbuild platform mismatch); the
  user tests on Windows.
