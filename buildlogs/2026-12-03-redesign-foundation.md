# Redesign foundation (Phase 5: OrkaOS DS V2 tokens, theme, a11y)

## Why
Part 1 of 7 of the OrkaOS Design System V2 redesign (plan/phase-5, decisions
R1–R17). The V2 tokens are live and every page renders on them, but no
layout changes yet. Frontend only, no schema change, deployable alone.

## What changed
- frontend/src/styles/orkaos-v2/: DS 2.5.1 `tokens.css` + `orka-v2.css`, vendored unedited, with VERSION.md.
- frontend/src/index.css: now only the entry point (Tailwind → tokens.css → orkavault.css, @config, @font-face).
- frontend/src/styles/orkavault.css: the old component classes moved here, all switched to V2 tokens (MIGRATION §1.2), in a `compat: remove in Phase 11` block. V2 focus outline, reduced-motion rule. Dropped the unused `.table-shell`, `.text-sub` and `.btn-block`.
- frontend/tailwind.config.js: DS preset translated to ESM `theme.extend`; dark mode keyed on `[data-theme="dark"]`. Compat `gray.*` and `brand.blue/red/green/amber/teal/indigo` re-pointed at V2 variables. Unused `navy` and old `orka.blue/neutral` removed.
- frontend/src/lib/themeContext.jsx: System/Light/Dark setting (default Light) plus Accessibility mode (`data-a11y`, localStorage, follows `prefers-contrast: more` until the user chooses). Same `theme`/`toggleTheme` API.
- frontend/src/components/TopBar.jsx: temporary dev-only (`import.meta.env.DEV`) Accessibility toggle.
- frontend/src/assets/fonts/: JetBrains Mono latin + latin-ext woff2 (from @fontsource-variable/jetbrains-mono 5.3.0) + OFL licence.
- frontend/src/assets/brand/: `orkavault.svg` built from the DS app-icon recipe (Knowledge green #188038 tile, Lucide `vault`, 1.75 stroke), `orkaos.svg`, `orca.png`. Not wired into the UI yet (Phase 7).
- frontend/src/lib/appInfo.js + vite.config.js: `APP_NAME`, `APP_VERSION` (`__APP_VERSION__` define), `DS_VERSION`.
- RevealModal.jsx, Vault.jsx, legal/LegalVersions.jsx: leaving tokens → V2 names (restyle only; R14).
- Deleted the dead pages `AdminDashboard`, `UserDashboard` and `ManagerDashboard`, and `components/PasswordTable` (they only referenced each other).

## Notes / gotchas
- **`orka-v2.css` is NOT imported yet** (the plan's own fallback). Its unlayered element resets (`button{padding:0;background:none}`, `h1–p{margin:0}`, `a{color}`) would beat every Tailwind utility. It also styles `.topnav/.sidenav/.pane/.iconbtn`, which the current shell uses. Phase 6/7: `@import … layer(components)`.
- It still uses `--brand-ring` (date picker, lines 1192/1214/1292), which the DS's own MIGRATION lists as removed. Define it in orkavault.css when importing, or tell the CEO.
- Visible changes: the white canvas, Sonar ink, new status colours, and the DS type scale. `text-sm` is now 13px, `text-base` 14px and `text-lg` 16px (smaller than before). Radii and shadows were already on the V1 scale, so they don't change. Inputs now get an outline focus ring instead of a box-shadow glow.
- CSP: no change needed (`img-src data:` already present; the fonts exceed Vite's 4 KB inline limit, so they're served from `'self'`).
- Verified here: the full stylesheet compiles with Tailwind 4.3.3 (scratch install, since the project's oxide binary is Windows-only). Legacy-config values are inlined, so there are no self-referencing variables. Changed JS/JSX passes a TS syntax parse. No leaving token is used outside the vendored file. Not verified here: rendering. Check each route in light, dark and Accessibility mode on Windows, plus the Electron console.
