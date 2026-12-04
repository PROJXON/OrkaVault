# Redesign React kit (Phase 6: OrkaKit parts as React components)

## Why
Part 2 of 7 of the OrkaOS Design System V2 redesign (plan/phase-6, decisions
R2, R4, R10–R12). Every V2 part OrkaVault needs now exists once, as a React
component on the DS's own `.ok-*` classes, so Phases 7–11 assemble screens
instead of writing CSS. Frontend only, no schema change. The only visible
changes are the 1:1 swaps in §4 (confirms, tooltips) and the DS base styles
that `orka-v2.css` brings.

## What changed
- **§0 handoff: `orka-v2.css` is imported** in `src/index.css` with
  `layer(components)` between `tokens.css` and `orkavault.css`. The compiled
  output declares `@layer theme, base, components, utilities`, so Tailwind
  utilities beat its element resets.
  - The pre-redesign shell classes that orka-v2.css also defines were renamed
    with an `ov-` prefix (104 spots, 17 files, scripted, class strings only):
    `ov-topnav`, `ov-sidenav`, `ov-sidenav-scroll`, `ov-pane`,
    `ov-pane-head/-inner/-scroll/-tabs/-active`, `ov-ph-title`, `ov-iconbtn`,
    `ov-brand-mark`, `ov-brand-name`, `ov-globalsearch`. I chose renaming over
    property-by-property overrides: the DS rules set properties ours don't
    (radius, float shadow, `.brand-mark` padding-right 44px, …), so
    overriding would leak. `.scroll-area` and `.nav-group` were kept (the DS
    versions are compatible).
  - `orkavault.css`: `:root { --brand-ring }` (orka-v2.css still uses it for
    the date picker; MIGRATION §1.2 removed it from tokens). The compat block
    also gets `a { color: inherit }`, because orka-v2.css colours every link
    brand-blue and the old pages relied on Tailwind's inherit.
- **Kit**: `frontend/src/components/kit/`, one file per part plus
  `index.js`:
  - Marks: Icon, ChipIcon, AppMark, Status, Health, Heart, Avatar, Tag.
  - Controls: Btn, IconBtn, Field, Check, Toggle, Seg, Chips, FilterBar,
    SearchBox.
  - Catalog: Row/RowList, Tile, ShowAll, Facts, Table.
  - Overlays: Popout, Confirm (+ ConfirmProvider/useConfirm), Menu,
    TooltipLayer, PopProvider/usePop, with shared `useOverlay.js` (focus trap,
    Escape, focus return, scroll lock, stacking).
  - States: Loader, Skeleton, Empty, ErrorState.
  - Forms: Head, Tabs/TabPanel, Progress, BandForm (+ scoreBands, FormHead,
    FormFoot).
  - Dashboard: Dial/Ring, StatTile/StatTiles/Delta/Spark, LoopRing/LoopCard.
- **Icons**: `styles/orkaos-v2/icon-map.json` vendored. The new
  `frontend/scripts/build-kit-icons.mjs` generates `kit/iconMap.js` with 221
  keys and 211 named Lucide imports, so the bundle stays tree-shaken (a dynamic
  `icons` import would pull in ~1,500). Only the `lc:` keys of the
  ui/status/object/field/progress groups are generated. `bp:` (BPMN) and the
  app/radar groups are skipped, since OrkaVault doesn't use them. All 211
  exports are checked against the installed lucide-react 1.27.0 (4 of them are
  aliases). `Icon` also accepts a Lucide component directly.
- **App.jsx**: mounts `PopProvider`, `ConfirmProvider` and `TooltipLayer`.
  `/dev/kit` (`pages/KitGallery.jsx`) is registered only when
  `import.meta.env.DEV`, via `React.lazy`, so production drops it. It sits
  outside `ProtectedRoute` (no auth needed) and uses sample data only.
- **§4 swaps**:
  - Every `window.confirm` is now the kit Confirm via `useConfirm()`, naming
    the object: ContentAdmin discard/restore draft, Users deactivate,
    Collections delete, Vault delete + force rotation, Directory deactivate.
  - Directory's hand-rolled "Revoke Access" modal → `<Confirm>`.
  - Directory's deactivate flow used to be `window.confirm` ×2, where Cancel on
    the second one meant "revoke now". It is now Confirm → a Popout with
    Cancel / "Yes: extend 6 months" / "No: revoke now". The API calls and
    alerts are the same. **Behaviour delta:** step 2 can now be cancelled.
  - 63 native `title=` on DOM elements → `data-tip=` (scripted). Where the
    title was an icon-only button's only name, the script added
    `aria-label` (38 buttons). Afterwards I fixed two cases by hand, for 36
    new aria-labels in all:
    - The three "Click to copy" buttons whose content IS the value
      (password, OTP, username) got their auto-added aria-label removed, so
      the value stays their accessible name.
    - RevealQrCode's icon-only button got an aria-label.
  - Component `title` props (Modal, DocsArticle, …) were left alone.
  - The pre-redesign sidebar `.navitem`s keep their own CSS tooltip, and
    TooltipLayer skips `.ov-sidenav .navitem` until Phase 7.
- ARCHITECTURE.md §3 now has a kit section and the conventions (data-tip,
  useConfirm, usePop), the `/dev/kit` route row, the `ov-` prefix note, and
  a §6 entry. `orkaos-v2/VERSION.md` is updated too.

## Security review (R14)
Reveal windows, grants, clearance, step-up, show-once keys and acceptance
gates are untouched. The swaps only change the UI around them:
- the confirm dialogs (same API calls, now behind a promise);
- the tooltip attribute names;
- aria-labels.

`useOverlay` adds no new dismiss paths to existing modals, because none of
the existing modals use it yet. The kit Confirm treats Escape and a scrim
click as "Keep it", and they're ignored while `busy`.

## Notes / gotchas
- Not moved to `usePop()` yet: the existing inline "Saved" messages and
  `alert()`s. Per plan §4 they move as each page is redesigned (Phases 8–11).
- Also left for Phases 8/10: the typed "DELETE" bulk-delete dialogs in
  Vault and Users. They're stronger than a Confirm (typed confirmation), so
  they stay until those pages are redesigned. Port them as Confirm +
  `children` (the text input).
- Behaviour visible from orka-v2.css base styles: in Accessibility mode
  every `<a>` is underlined (DS rule). Native date inputs get the DS
  calendar glyph.
- Seg / Tabs use roving tabindex (arrow keys). Menu opens on click or
  ArrowDown and focuses the first item. Escape closes it and returns focus.
- Verified here:
  - TS syntax parse plus relative-import and kit-export resolution over 73
    files (0 problems).
  - Every icon key used in the kit and gallery exists in iconMap.js.
  - There are no hex or `rgb(` colours in `components/kit/`.
  - No native `title=` is left on DOM elements.
  - The full stylesheet compiles with Tailwind 4.3.3 (scratch install), with
    orka-v2.css inside `@layer components`.
- Not verified here (the user checks on Windows):
  - rendering;
  - `/dev/kit` in light, dark and Accessibility mode at 1440 and 390 px;
  - a keyboard-only pass on Popout, Confirm, Menu, Tabs and Seg;
  - that the old shell still looks unchanged with orka-v2.css loaded;
  - the Electron console.
