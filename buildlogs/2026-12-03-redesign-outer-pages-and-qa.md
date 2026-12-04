# Redesign outer pages, compat removal, QA checklist (Phase 11, last redesign phase)
Date: 2026-12-03

## Why
Plan `plan/phase-11-redesign-outer-pages-and-qa.md`: move the last screens
(Requests, Profile, Documentation, sign-in pages, /legal/*, the gates) onto the
OrkaOS DS V2 kit, then delete the Phase 5 compat layer so nothing pre-redesign
is left, and write the manual QA checklist (the DS sweep can't run on a Vite
app). No schema change, no backend change.

## What changed
- `pages/Requests.jsx`: page app, no header. Two cards: **Current** (pending,
  or approved with the grant still open) and **Past** (denied, or access
  ended). Kit `Table` (sortable, "Show all"), status as kit `Status`
  (Pending / Approved / Denied / Ended, icon + colour + word), live countdown
  kept, row → `/vault?select=<id>`, ErrorState + retry, empty state with
  "Find an entry".
- `pages/Profile.jsx`: kit `Tabs` Profile · Security · Discord
  (MANAGER/ADMIN) · My agreements. Before MFA is set up the page is only the
  warning note + the MFA card (as before). Inline success banners → `usePop`;
  errors stay in place. Avatar falls back to the kit `Avatar` (initials)
  instead of the old OrkaVault.png. Remembered-device revoke now goes through
  a kit **Confirm** (R11; it had no confirm). The Notifications tab in the
  plan was dropped: there are no notification preferences in the API, and
  the only toggle component (`NotificationToggle.jsx`) was unused.
- `components/MyAgreements.jsx`: one card per policy, kit `Table`, Current tag,
  "View current" for minor updates, View → the version page. Retry on error.
- Documentation: `DocsArticle` = right-aligned tools row + the article as one
  `ok-card` + a quiet "On this page" side card (above the article under 900 px
  of work area). Hand-made breadcrumbs and H1 page headers removed (the path
  pill already shows Docs › Policies › …; brief rule 8 / OK-H10). `DocsHome`
  → kit `Tile`s; `PoliciesIndex` → kit `Row`s; `RestApiDocs` → kit
  SearchBox / Field / Btn / Tag / Empty / ErrorState / Skeleton, Copy → pop.
  **The REST API page keeps its in-page ADMIN check** (server 403 unchanged).
- Sign-in pages: new `components/AuthFrame.jsx` (grid canvas `.ov-canvas`, the
  OrkaVault mark, one centered raised card, legal links under it) +
  `PasswordField` (show/hide icon button inside the input). `Login.jsx` and
  `Register.jsx` use it with kit `Field`/`Check`/`Btn`; one filled button
  each. NOTICE_BANNER (`SystemUseBanner`) and REGISTER_TERMS_LABEL still come
  from the content registry (4b rule).
- Gates: `SystemUseNotice.jsx` is a full-page raised card on the grid canvas,
  **deliberately not a kit Popout** (a Popout would add an X, Escape and scrim
  dismiss; this gate must only end with Accept or Sign out). Kit `Check`,
  `ChipIcon` heads, `Btn`. `ConsentBanner.jsx` → a floating raised card at the
  bottom; Reject optional and Accept are both `tonal` (identical, no nudging);
  Manage uses kit `Check`. `GoogleAuthGate.jsx` → kit button classes; Google's
  "G" keeps its official colours (V15 / OK-I6).
- Legal: `LegalLayout.jsx` = floating top row (Back, mark, Print and theme
  IconBtns) + article card + TOC side card on the grid canvas; print styles
  kept and extended (no card shadow/border/padding, no grid). `.legal-prose`
  was already on V2 tokens with the title at `--fs-4xl` (30 px).
  `LegalVersions.jsx` → kit `Tag`s and an icon; `LegalDocument.jsx` "Cookie
  settings" → kit `Btn`.
- Stragglers from earlier phases still on compat classes:
  `CustomFieldsEditor.jsx` (Vault add/edit; kit inputs + IconBtns, logic
  unchanged), `HealthPill.jsx` (now a kit `Tag` with an icon: Weak / Medium /
  Strong / SSO), `QrUploadList.jsx` (kit `Btn`), `DashboardLayout.jsx` pre-MFA
  frame (grid canvas + floating top row, "Sign out"), `LegalLinks.jsx`
  (`.ov-legal-link`: grey, blue on hover).
- **Deleted (unused):** `RevealModal.jsx`, `RevealQrCode.jsx`,
  `NotificationToggle.jsx` (no imports anywhere, incl. Electron).
- **Compat layer removed:** the whole `compat: remove in Phase 11` block in
  `styles/orkavault.css` (`.btn*`, `.card*`, `.surface`, `.text-muted`,
  `.ov-iconbtn`, `.field-label`, `.input/.select/.textarea`, `.health-tag`,
  `.badge-pill`, `.row-card*`, `.admin-*`, `.coll-*`, `.acc-*`, `.scrim`,
  `.modal*`, and `a { color: inherit }`), the `.custom-scrollbar` and old
  responsive `.modal/.admin-tile/.ov-iconbtn` rules; `.scroll-area` and the
  legal-prose rules moved to a permanent "Shared helpers" block.
  `tailwind.config.js`: the `gray.*` and `brand.blue/teal/green/amber/red/
  indigo` remaps removed. New permanent CSS block "Outer pages (Phase 11)".
- MIGRATION §4 code checks: `.ov-qr-img` background `#fff` →
  `var(--orka-neutral-0)`; print redaction label `#dc2626` →
  `var(--error-text)`.
- Docs: `ARCHITECTURE.md` §3 (design-system paragraph rewritten: no compat
  layer; outer-pages layout; AuthFrame/HealthPill; dead components removed;
  route table paths `documentation/…`; React 19), `CLAUDE.md` frontend UI
  convention + React 19, `README.md` tech stack.
- QA: `docs/redesign-qa-checklist.md` (root `docs/`, gitignored on purpose):
  the matrix (1440/1366/1280/390 × light/dark/Accessibility, browser and
  Electron), the global DS checks, page-by-page steps, and every
  `QA-CHECKLIST.md` line and V1–V20 marked applies / doesn't apply with why.
- Backlog: `plan/backlog/mfa-qr-local.md` (see below).

## Security diff review (R14: restyle only)
- **Login / MFA verify:** `handleSubmit`, `handleGoogleSuccess`,
  `attemptDeviceSigning`, `handleMfaSubmit` untouched (same calls, same
  device-key generation and IndexedDB save, same navigation).
- **Register:** submit still refused without the Terms box; the Google
  button is still not mounted until it's ticked; `acceptedVersions` and the
  `currentVersions` re-ask path unchanged. The random-password generator is
  unchanged (still `Math.random`; see the open offer below).
- **Policy gate:** same `POST /auth/acknowledge`, same re-ask path; still no
  way out but Accept or Sign out (not converted to a Popout for this reason).
  The NOTICE text is still shown in full (AC-8).
- **Consent:** same `setConsent` values; Reject and Accept equal weight.
- **Profile MFA:** setup / enable / disable calls and the local key cleanup
  (`localStorage mfaDeviceId` + `deletePrivateKey`) copied verbatim; the
  last-device guard kept (now an in-place error instead of scroll-to-top).
  Device revoke gained a Confirm (stricter, not looser).
- **REST API docs:** in-page ADMIN check kept; the server gate is unchanged.
- No server-side check removed or relied on less. No backend change.

## Found, not changed (R14)
- **The MFA setup QR is drawn by `api.qrserver.com`**, so the `otpauth` URI
  (with the TOTP secret) goes to a third party on every MFA setup. Left as-is
  because Phase 11 is restyle-only; logged in `plan/backlog/mfa-qr-local.md`
  (small fix: render the QR locally; needs one frontend package).

## Deviations from the plan
- No Profile "Notifications" tab (nothing to configure; see above).
- Policy gate = full-page card, not a kit Popout (see above).
- OK-P14 (DS calendar date picker) not met: date fields use the browser
  input (Profile, Register, Users end date). Listed in the QA checklist.

## Verify
- Sandbox: TS syntax parse + relative import/export + icon-key check on 31
  JSX files (all OK); Tailwind 4 compile of `src/index.css` (OK, 0 warnings,
  new classes emitted, no `.btn-primary`/`.health-tag`/`gray-*` left); scans:
  no compat class or Tailwind palette colour in any className, no literal
  colour outside `:root` except print fallbacks and the Google "G", no native
  `title`, no emoji; the only leaving token is `--brand-ring` (kept because
  the vendored orka-v2.css reads it).
- Not run here: the app itself (no DB; Vite doesn't start in this sandbox).
- User: runs `docs/redesign-qa-checklist.md` on Windows; open issues are
  fixed in this phase; ship at 0 open. Then phases 5–11 move to
  `plan/completed/`.
