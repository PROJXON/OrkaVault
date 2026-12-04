# Vendored OrkaOS Design System V2

- **DS version:** 2.5.1 (per the DS `README.md`)
- **Copied:** 2026-12-03, from `orkaos-design-system-v2/dist/`
- **Files:** `tokens.css`, `orka-v2.css` (from `dist/`), `icon-map.json`
  (from `icons/`, copied 2026-12-03 in Phase 6), byte-for-byte copies

**Never edit these files.** Overrides and app-specific classes go in
`src/styles/orkavault.css`. To upgrade, re-copy the files from the new DS
(`dist/` and `icons/icon-map.json`), run `node scripts/build-kit-icons.mjs`
from `frontend/`, and bump the version here and `DS_VERSION` in
`src/lib/appInfo.js`.

## What is imported where

- `tokens.css` is imported by `src/index.css` (custom properties only; safe
  unlayered).
- `orka-v2.css` is imported by `src/index.css` **inside `layer(components)`**
  (Phase 6): its bare-element resets (`button`, `a`, `h1`–`p`) are unlayered
  in the file and would otherwise beat every Tailwind utility.
  - It defines `.topnav`, `.iconbtn`, `.sidenav`, `.pane*`, `.brand-mark`,
    `.globalsearch`. The pre-redesign shell's own classes with those names
    were renamed `ov-*` so the DS rules don't reach them (Phase 7 replaces
    that shell with the DS one).
  - It still uses `--brand-ring` (date picker), which `tokens.css` no longer
    defines (MIGRATION §1.2). `orkavault.css` defines it.
  - It colours every `<a>` brand-blue; `orkavault.css`'s compat block keeps
    `a { color: inherit }` until Phase 11.
- `icon-map.json` is not imported at runtime. `scripts/build-kit-icons.mjs`
  reads it and generates `src/components/kit/iconMap.js` (Lucide named
  imports, so the bundle stays tree-shaken). Re-run it after re-copying.

## Not vendored

- `orka-v2-brand.css`: 20 base64 Google-app PNG marks; we only need the orca
  mark, copied as `src/assets/brand/orca.png`.
- `orka-v2.js`, `orka-v2-icons.*`, `orka-v2-fleet.*`: Apps Script runtime, not
  used (React kit in `components/kit/`, decision R2; icons come from
  `lucide-react` via `icon-map.json`, R4).
- `tailwind.preset.js`: translated into `tailwind.config.js` instead.
