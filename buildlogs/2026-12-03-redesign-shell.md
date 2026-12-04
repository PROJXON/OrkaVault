# Redesign shell (Phase 7: the floating V2 shell)

## Why

Redesign part 3 of 7 (`plan/phase-7-redesign-shell.md`). Every
authenticated page now sits in the OrkaOS DS V2 shell: the floating
sidebar and top row from `layout/SHELL.md`, as refined by
`dist/V2-BASELINE.md` V1–V5 (the 2.3+ text wins where they disagree).
Pages themselves are unchanged; they lose their own headers in 8–11.

## What changed

Backend
- `routes/misc.ts`: `GET /api/integrations-status` [ADMIN] →
  `{ workspace, discord, gchat, externalAuditApi }`, each `"ok"`/`"off"`
  (`"warn"` reserved). Workspace = `isWorkspaceMonitoringConfigured()`;
  Discord/Chat = the `*_WEBHOOK_URL` OrganizationPolicy row is enabled and
  non-empty (the same rule `sendChatAlert` uses, so a saved-blank URL is
  "off"); external API = `EXTERNAL_API_ENABLED`. Booleans only, never URLs.
  Read-only, so no audit row. Internal route, so `rest-api.md` unchanged.

Frontend
- `components/DashboardLayout.jsx` rewritten: the DS's `K.shell()` markup
  (`.app` > `header.topnav` + `.appbody` > `nav.sidenav` +
  `main.workarea`), so `orka-v2.css` does the layout (grid canvas, raised
  cards, 12 px gaps). Pages render in `.ov-work-scroll` (14 px fade). The
  MFA-setup layout is untouched (Phase 11).
- New `components/shell/`:
  - `nav.js`: the groups/items, one list for the sidebar and the crumbs.
  - `crumbs.js`: `crumbsFor(pathname, tail)` and `useCrumbTail(label)`;
    Vault uses it for "Vault / <entry name>".
  - `Sidebar.jsx` (replaces `components/Sidebar.jsx`): brand row (orca,
    two-tone name, rail chevron), Add, folding groups, red counts, the
    bottom rows; click on empty sidebar space folds/opens the rail.
  - `TopBar.jsx` (replaces `components/TopBar.jsx`): path pill, centered
    search, role segment, theme switch, bell, profile oval + menu.
  - `IntegrationsFold.jsx` (ADMIN) and `AboutPanel.jsx` (kit `Popout`).
- `NotificationBell.jsx`: restyled only (`.iconbtn.bell` + `.badge-red`,
  `.ok-alerts` list with blue/green seen dots and a chip per type, the
  detail modal is now a kit `Popout`, the approval toast uses kit parts).
  The fetch / SSE / 60 s poll / toast logic is byte-identical (checked
  with `git diff --ignore-cr-at-eol`).
- `kit/Menu.jsx`: optional `header` node, and items with `checked` become
  `menuitemcheckbox` with a check (profile menu). Backwards compatible.
- `kit/Tooltip.jsx`: the `.ov-sidenav .navitem` skip is gone; it now also
  shows the DS's `data-tip-collapsed` labels, only while the sidebar is the
  rail, placed beside the icon.
- `lib/appInfo.js`: `versionPill()` ("V1.4"; "dev" in dev) and `ABOUT`
  (the About text; a constant, not 4b content, per plan §4).
- `pages/Vault.jsx`: `?add=1` opens AddEntryModal (ADMIN only; the
  param is then removed), and the crumb tail.
- `pages/Settings.jsx`: follows a new `?tab=` while already open (the
  OS Integrations rows link to tabs).
- `styles/orkavault.css`: deleted the pre-redesign shell rules
  (`ov-topnav`, `ov-brand-*`, `ov-globalsearch`, `role-toggle`,
  `theme-switch`, `menu*`, `notif`, `ov-sidenav`, `navitem`, `nav-*`,
  `hamburger`, `mobile-scrim` and their media queries). New permanent
  "V2 shell, OrkaVault extras" block for the bits the DS doesn't draw.
- `ARCHITECTURE.md`: route table, layout + sidebar paragraphs, file map.

## Decisions and deviations

- **Home is not in the sidebar yet.** `/home` arrives in Phase 9, which adds
  it. "Start phase 7" was taken as accepting that.
- **Manage console stays** as the first Manage item (the plan's list omits
  it, but `/manage` is still a live page until Phase 9/10 decide).
- **Add for non-admins.** `RequestModal` needs an entry, so "Request
  access" goes to the Vault and focuses the search instead of opening the
  modal empty. Creating entries is ADMIN-only on the server
  (`POST /api/accounts`), so only ADMIN gets "Add entry".
- **Phone breakpoint is 700 px**, not the plan's 660: the vendored
  `orka-v2.css` switches the shell to the rail at 700, and we don't edit it.
  At ≤ 700 the sidebar is always the rail and opens over the page (with a
  scrim) until you navigate. The old hamburger is gone.
- **No page headers** are removed here (plan §1): each page loses its
  `<h1>` in its own phase.
- **"What's new"** is omitted from the profile menu: nothing to show yet.
- **OS Integrations rows** use Lucide icons (globe, webhook, chat, code):
  the DS's Google/app marks are CSS backgrounds from `orka-v2-brand.css`,
  which we don't vendor. Workspace links to Workspace activity (it's
  configured by env, not in Settings); Discord/Chat → Settings → Alerts;
  the audit API → Settings → Integrations.
- **Role segment** shows User · Manager (MANAGER) or User · Manager · Admin
  (ADMIN), per R5. The preview notice ("Previewing as …, Exit preview")
  stays, as a floating card at the top of the work area.
- **Bell count** shows `9+` above nine (DS), was `99+`.
- **Labels** are sentence case to match the DS ("My requests", "Users &
  roles", "Health audit", "Audit log").
- The Policies children (Phase 4d) aren't a DS part: kept as an indented
  list with a chevron, hidden on the rail.

## Follow-up fixes

- **Vault: the canvas grid showed over the top of the panes** (user report).
  `Vault.jsx`'s root still had `-m-6 w-[calc(100%+48px)]
  h-[calc(100%+48px)]`, which cancelled the old layout's `p-6`. With the
  shell's smaller padding it pulled the panes into `.ov-work-scroll`'s 14 px
  top fade (`mask-image`), so their tops went see-through, and it made the
  page overflow. The root is now `h-full flex flex-col`. No other page used
  the trick.
- **Rail padding** (user report, screenshot). (1) The orca sat on the
  rail's top edge: orka-v2.css's `.app.nav-collapsed .sidenav .brand-mark
  { padding: 0 }` outranks its own later rail padding rule; orkavault.css
  repeats that selector later with `padding: 12px 0 8px`. (2) The legal
  links still showed on the rail, wrapped word by word: the hide rule was
  in the components layer, which loses to LegalLinks' Tailwind `flex`
  utility. It is now an unlayered rule. Lesson: a rule that must beat a
  Tailwind utility on the same element can't live in `@layer components`.
- **Vault still looked broken** (user report, second screenshot). The
  pre-V2 panes were one flat edge-to-edge slab (middle pane ≈ canvas
  colour), so the grid strip above it read as drawn over the pane, and the
  `1.1fr 1.4fr 1fr` columns couldn't shrink below long alert text, pushing
  the Dashboard pane off-screen. Interim fix until Phase 8: the Vault root
  carries `ov-pane-page`, and `.ov-work-scroll:has(> .ov-pane-page)` drops
  the page padding, fade and outer scroll. `.vault-workspace` uses
  `minmax(0, …)` columns with the 12 px pane gap. `.ov-pane` is a floating
  white window (hairline, 18 px radius, `--shadow-float`), and the
  `pane-mid` well tint is gone.

## Security review (R14)

- The role segment only calls `setViewAsRole`; `authContext` applies a
  preview only for a strictly lower role than the real one, and the API
  still checks the real role on every call. Nothing new is granted.
- `/api/integrations-status` is `requireAuth` + `requireRole("ADMIN")` and
  returns four `ok`/`off` strings. No URLs, key paths or env values.
- The sidebar hides OS Integrations for a previewed lower role; the endpoint
  stays ADMIN-only regardless.
- No change to reveal windows, grants, clearance, step-up or acceptance
  gates. `?add=1` only opens the existing form for ADMIN.

## Verify

- `tsc --noEmit` (backend): clean.
- Syntax parse of every touched JSX/JS file, with relative imports
  resolved and named imports checked against their exports: 14 files OK.
  All 18 new icon keys exist in `kit/iconMap.js`; the Lucide names exist
  in `lucide-react.d.ts`.
- Tailwind 4.3.3 + PostCSS compile of `src/index.css` (scratchpad): 0
  warnings; the new classes are present, the removed ones gone.
- Not run here: the app itself (Vite won't start in this sandbox). The
  user checks on Windows: each role and each view-as, rail by sidebar
  click and by the chevron, folding groups, counts, bell live update,
  theme switch, Match system theme + Accessibility mode from the profile
  menu, the About panel, OS Integrations (ADMIN), 1440 / 1280 / 390 px,
  Electron.
