# Redesign Manage pages (Phase 10: every MANAGER/ADMIN page on the V2 page layout)
Date: 2026-12-03

## Why
Plan `plan/phase-10-redesign-manage-pages.md` (DS SHELL §5 page apps, brief
rule 8 "no page header", ADOPTION Path B pass 2 noise test, R10–R14). No
schema change, no backend change.

## What changed
- `styles/orkavault.css`: new permanent block "Manage pages (Phase 10)":
  `.page.ov-mpage` layout, `.ov-mpage-error` (in-place failure line), table
  cell helpers (`ov-cell-main/-sub/-wrap`, `ov-tags`, `ov-row-actions`), form
  grids, `.ov-distbar` (health distribution bar), the expandable-row list
  (`.ov-coll*`, shared by Collections and Workspace activity), Health's
  top row, Manage console chart boxes + legend, Workspace detail rows,
  Integrations `.ov-nox` (show-once key step has no X), ContentAdmin editor
  layout. All on V2 tokens; no hex.
- Every page below: no page header, one right-aligned kit `FilterBar` (or
  kit `Tabs` with icons), blocks as `.ok-card`s, kit `Table` (sortable heads,
  numbers right, "Show all N"), kit `Skeleton` / `ErrorState` / `Empty`,
  `alert()` and inline "Saved" text → `usePop()` (failures also in place).
  Helper paragraphs removed by the noise test; what still matters became a
  `Field` hint or a tooltip.
- `pages/Approvals.jsx`: one card, pending oldest first; Approve is the one
  filled button per row (one click, unchanged). **Deny is irreversible**
  (a denied request can't be reopened), so it's a kit `Confirm` that holds the
  required reason (`actionDisabled` until there is one). API errors shown
  verbatim.
- `pages/Users.jsx`: FilterBar (search · department · Active/Deactivated
  seg with counts · Bulk select toggle). Registrations waiting for approval
  get their own card first. **Inline role/department selects in the table
  are gone**; editing is one wide `Popout` with tabs (Profile, Role &
  clearance, Collections, End date). Save makes the same three calls in the
  same order (role if changed → end date → profile). Deactivate → `Confirm`
  naming the user. Bulk delete → `Confirm` naming the user(s), typed
  "approve" kept. Pending users can be edited too (they could have their
  role changed inline before).
- `pages/Collections.jsx`: expandable rows kept (custom list; the kit
  `Table` has no row expansion); entry chips are kit `ChipIcon` buttons into
  the Vault. New/Edit moved from inline forms to a `Popout` (create still
  sends name + description only; edit adds managerIds). Delete → `Confirm`.
- `pages/ManagerCollections.jsx`: collection chips with counts + one table.
  Health uses the kit ring when `healthScore` is present.
- `pages/Directory.jsx`: FilterBar (search · role seg with counts), org stat
  tiles + **entry-health distribution bar**, people table; a row opens the
  dossier `Popout` (was a slide-over). Grant edit/revoke, Deactivate →
  GAP-or-revoke flow unchanged (alerts → pops).
- `pages/Health.jsx`: stat tiles (weak/medium/strong) + the **Vault health
  dial top right** (`lib/vaultHealth.js`, R6), table weakest first, label
  chips with counts.
- `pages/Audit.jsx`: FilterBar = actor + action selects · **category chips
  with counts** · date seg (Today/7 days/30 days/All; replaces the date
  picker). Categories come from `GET /api/docs/rest-api` (ADMIN, the
  `auditActions.ts` catalog), so no backend change; if that call fails the
  chips are just left out.
- `pages/WorkspaceActivity.jsx`: tabs with icons (Events, Connected apps,
  Devices, Recovery). Events is a 5-column table (app under the event,
  location + IP under the user). The likely device stays labelled
  "Inferred, ±gap" with the explanation as a tooltip (UX §10). Per-row
  Refresh = icon buttons with `data-tip`; Devices' Refresh also opens the row.
  Same calls as before (Connected apps still syncs all on load).
- `pages/ManageConsole.jsx`: reports only. Nav tiles removed (they repeated
  the sidebar). Charts follow REPORTING.md: no captions, colours read from
  the DS tokens at runtime (`--c1…c8`, success/warning/error; re-read on
  theme/a11y change), white raised tooltips, animate on first draw only
  (off under reduced motion / Accessibility mode). Connected-apps doughnut
  is top 7 + "Other" (8 DS series colours; was top 10).
- **Manage console is ADMIN-only now** (`shell/nav.js`, `App.jsx` route
  guard). For a Manager it only held links: `GET /api/directory` is
  ADMIN-only, so their charts never loaded. This also answers the Phase 7
  "empty work area on /manage" question.
- `pages/Settings.jsx`: tabs with icons; every form is kit `Field`s;
  same `POST /policies/bulk` names/types. Department delete → `Confirm`
  (typed "Yes" kept when users are assigned).
- `components/settings/IntegrationsTab.jsx`, `components/ContentAdmin.jsx`:
  restyled on kit parts (see the diff review below).
- `ARCHITECTURE.md`: `/manage` role, sidebar group list, Manage console
  paragraph rewritten + a Manage pages layout paragraph.

## Security diff review (R14: restyle only)
- **API key create/regenerate (IntegrationsTab):** plaintext still only in
  `KeyDialog` local state, cleared on Done and unmount. While shown: Escape
  is blocked by the same window-capture listener (it runs before the kit
  overlay's document listener), the pop-out's `onClose` is a no-op, scrim
  dismiss is off and the X is hidden (`.ov-nox`); only Done, enabled by
  "I've stored this key", closes it. Step-up unchanged: 6-digit
  `mfaCode` required (`pattern`, `required`, submit disabled until 6
  digits), cleared after a failed attempt; same endpoints and bodies.
  Revoke → kit `Confirm`, same `DELETE`.
- **Role/clearance changes (Users):** same calls/order; the server still
  refuses self role change and non-ADMIN callers.
- **Bulk delete (Users):** typed "approve" kept, same endpoint.
- **Content publish (ContentAdmin):** logic copied verbatim (autosave seq,
  `canPublish`, `canSubmit`, TBD confirm, minor-fix soft warning, payload
  `requiresReacceptance`/`draftBanner`/`allowTbd`). Buttons unchanged in
  meaning: outlined "Publish minor fix", filled re-acceptance label.
- **Manager reveal (My collections):** same RevealPassword/RevealOtp,
  clearance check, `vault-protected` + copy/drag/context-menu guards.
- No server-side check removed or relied on less.

## Notes / gotchas
- The kit `Table` has no row expansion; Collections and Workspace accounts
  use the shared `.ov-coll` list instead.
- Chart.js can't read CSS variables, so ManageConsole reads them with
  `getComputedStyle` one frame after a theme change (ThemeProvider sets
  `data-theme` in its own effect, which runs after the page's).
- Settings → Policies: Health score/rotation helper texts trimmed to hints;
  Content list group hints removed (noise test).

## Verify
- Sandbox: TS syntax parse + relative import/export + icon-key check on all
  14 changed JSX/JS files (OK); Tailwind 4 compile of `src/index.css` (OK,
  all new classes emitted); grep: no `window.confirm`, `alert(`, native
  `title=` or hex colours in the changed files.
- Not run here: the app itself (no DB; Vite doesn't start in this sandbox).
- User checks on Windows, as ADMIN and MANAGER, 1280 and 390 px, light/dark/
  Accessibility: each page's main action, filters, empty states (no pending
  approvals), every Confirm; Integrations create → key shown → Esc/scrim do
  nothing → Done; Content publish both buttons; Manager no longer sees
  Manage console and `/manage` redirects to Home.
