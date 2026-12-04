# Redesign Vault panes (Phase 8: three-pane workspace, add and edit forms)

## Why

Redesign part 4 of 7 (`plan/phase-8-redesign-vault-panes.md`). `/vault` now
matches the OrkaMaster Catalog screen (`proof/orkamaster-app.html`
`paneCatalog/paneWork/paneDash`, SHELL §4, V2-12, V6, V12), replacing the
interim Phase 7 panes. No backend or schema change.

## What changed

Frontend
- `pages/Vault.jsx` (964 lines) split into `pages/vault/`:
  - `VaultPage.jsx`: state, data loading, every API call, modals, layout.
  - `Pane.jsx`: the DS `K.pane` markup (rail button, head, `.pane-ctl`
    Thirds/Half/Full/Collapse, toolbar, scroll, foot) + `usePaneSizes`
    (DS `K.paneSize` rules, localStorage `ov.vault.panes`).
  - `CatalogPane.jsx`, `WorkspacePane.jsx`, `DashboardPane.jsx`.
  - `vaultUtils.js`: formatters, `hasSufficientClearance`,
    `hasDirectAccess`, `accessState`, `getGrantExpirationInfo` (moved
    from Vault.jsx unchanged).
  - `Vault.jsx` is now a one-line re-export; App.jsx untouched.
- `lib/vaultHealth.js`: `vaultHealth()` (R6: mean healthScore of the
  viewer's LOGIN entries, null when none), `weakCount`, `rotationDueCount`.
  Phase 9's Home must use it.
- Catalog: search + Filters (count) + list/gallery Seg. The DS `.m-filters`
  panel holds chips with counts in groups (Favorites, Access, Health, Type,
  Platform, Collection; OR within a group, AND across) and the sort. Active
  chips show as removable `.ok-pill-on` pills when the panel is closed.
  Rows/tiles: type chip · name · access Status icon · health ring (logins)
  · heart. `ShowAll` after 30 rows (24 tiles). ADMIN head tools: QR codes
  pending (N) with a red count, Add, ⋯ menu (Sync Workspace, Bulk import,
  Select entries).
- Bulk delete: the typed-"approve" dialog is now the kit `Confirm` with a
  `Field` child. `kit/Confirm.jsx` gained `actionDisabled` (backwards
  compatible).
- Workspace: Empty states (pick an entry / empty vault → Add for ADMIN).
  Head: entry name, Dashboard toggle (≤ 1060 only), heart, Edit (ADMIN),
  ⋯ (ADMIN: Access history, Force rotation, Delete…), close. Tabs:
  Overview (status, health, Facts), Access (secrets), Activity (ADMIN,
  `AccessHistoryList` inline). Foot: the one filled action.
- Dashboard: Dial (Vault health) + Entries tile, then Weak passwords,
  Rotation due, My active grants; Favorites and My recent requests as
  `.ok-mini` rows.
- Forms: `AddEntryModal` / `EditEntryModal` → `Popout wide` + live
  `BandForm`, sections from the new `components/EntryFormSections.jsx`
  (Basics, Secret, Access & rotation, Custom fields, Two-factor / SSO for
  logins). `needs` are only what the API requires (name, username for
  logins, password/note on create, QR when the policy requires it), so the
  progress bar and "To finish" match the server. Submit payloads and the
  client-side QR check are unchanged. `generatePassword()` moved there
  unchanged.
- `RequestModal`, `BulkImportModal`, `QrPendingModal`, `AdminQrModal`,
  `AccessHistoryModal` → kit `Popout` (restyle; same calls and payloads).
  `AccessHistoryModal.jsx` also exports `AccessHistoryList`.
- Notices: every `alert()` → `usePop()` (Deleted, Saved, Added to the vault,
  Request sent, Rotation forced, Workspace sync result; failures red).
- `styles/orkavault.css`: deleted the interim pane / `cat-card` / `heart` /
  `dash-card` / `kpi` / `mini-row` rules and the 1024 px pane media query;
  new permanent "Vault three-pane workspace (Phase 8)" block (workspace
  padding, the `.workspace.dash-open` slide-over, filters, bulk bar,
  secret pills, custom-field rows, history, dashboard minis, pop-out notes).
- `ARCHITECTURE.md`: file map, route row, Vault paragraph, notable
  components.

## Decisions and deviations

- **Custom field values live in the Access tab, not Overview** (plan said
  Overview). `useAccountReveal`'s click-outside auto-hide works through one
  `containerRef`; if fields sat in Overview and the password in Access, a
  hidden tab's container would unmount and leave revealed values in
  memory with no click-outside. All secrets (password, OTP, admin QR,
  custom fields) share one `.vault-protected` container; Overview lists the
  field names only. Leaving the Access tab is a click outside, so it hides
  everything.
- **Foot "Reveal"** switches to Access and calls the same
  `reveal.show("password")` RevealPassword's eye calls. Nothing new is
  revealed: the server still decides.
- **Request access is hidden while a request is pending** (UX only; the
  status shows instead).
- **Admin QR is now a portalled Popout**, so a click inside it is outside
  the reveal container and hides any shown password. Only more hiding.
- **No "Favorites first" sort** (V6: nothing reorders on a heart click).
  Sorts: A to Z (default), Lowest health, Newest.
- **Alerts card dropped** from the Dashboard: the bell is the one place.
- **Filters are the DS inline panel** (`.m-filters`, as in the proof), not
  a floating popover.
- **No "Last rotated" fact**: `GET /api/accounts` doesn't return it (no
  backend change in this phase). Owner shows for ADMIN only (that's when
  the API sends `ownerName`).
- **No "Save draft"**: Accounts have no draft state; adding one is a schema
  change. Follow-up if wanted.
- `.pane-tabs` replaces `.ov-pane-tabs` and moves from 1024 px (viewport)
  to the DS's 660 px work-area container query.
- New files are LF; repo files are CRLF. Git normalises if configured;
  otherwise harmless.

## Security review (R14)

`git diff --ignore-cr-at-eol` on the reveal/request/QR files (the diff
against HEAD also shows the uncommitted Phase 6 `title` → `data-tip`
lines):
- `RevealPassword.jsx`, `RevealOtp.jsx`, `CustomFieldRow.jsx`: className
  strings only (amber Tailwind → `ov-secret*` token classes); the OTP idle
  button is now an outlined `ok-btn`. No hook, timer, state or handler line
  changed. Copy/context-menu/drag blocking and `userSelect: none` kept.
- `lib/useAccountReveal.js`: unchanged.
- `AdminQrModal.jsx`: same `POST /accounts/:id/reveal-qr`, same ADMIN-only
  render (WorkspacePane `isAdmin`), image protections kept, wrapper gained
  `vault-protected` (print redaction).
- `RequestModal.jsx`: same `POST /requests` payload.
- Grant/clearance gating (`hasSufficientClearance` / `hasDirectAccess` /
  `hasGrant`) and the grant-expiry / renewal / `handleGrantRevealed` logic
  moved verbatim into `vaultUtils.js` / `VaultPage.jsx` / `WorkspacePane`.
- The 90 s window, grant timers, step-up and server checks are untouched.

## Verify

- Syntax parse of the 20 touched JS/JSX files with relative imports
  resolved, named imports checked against exports, and icon keys checked
  against `kit/iconMap.js`: OK.
- Tailwind 4.3.3 + PostCSS compile of `src/index.css` (scratchpad): 0
  warnings; new classes present, removed ones gone.
- Not run here (Vite won't start in this sandbox). The user checks on
  Windows, per role: select/heart/filter (nothing jumps), pane sizing and
  rails, request → approve → reveal → auto-hide, OTP reveal, ADMIN QR, add
  login + secure note, edit, delete confirm, bulk delete, bulk import,
  1440 / 1280 / 1024 / 390 px, light / dark / Accessibility, Electron.

## Follow-ups offered

- Password generator uses `Math.random`; `crypto.getRandomValues` is a
  small, safe swap.
- Draft state for entries (schema change).
