# Redesign Home (Phase 9: Home page, weekly progress ring, Workspace alert acknowledge)
Date: 2026-12-03

## Why
Plan `plan/phase-9-redesign-home-and-progress.md` (R7, R17; DS V2-BASELINE V7
"the home answers what now"). Decisions from the user on 2026-12-03:
- Managers see the user view, plus stats for their own Collections, plus
  their approval stats.
- Admins get the "Workspace alerts reviewed" step, backed by a real
  Acknowledge action.
- The greeting line stays.

## What changed
- `backend/prisma/schema.prisma`: additive changes only.
  - `AuditLog @@index([userId, action, timestamp])`.
  - `WorkspaceActivityEvent.reviewedAt` / `reviewedById` and `@@index([flagged, reviewedAt])`.
  - New `LoopProgress` model (+ the `User.loopProgress` relation).
- `backend/src/services/home.ts` (new): `buildHome` and `evaluateLoop`.
  `backend/src/routes/home.ts` (new): `GET /api/home` and `/api/home/loop`, mounted before misc in `index.ts`.
- `backend/src/routes/workspaceActivity.ts`:
  - `POST /:id/acknowledge` and `POST /acknowledge-all` [ADMIN], each audited in the same transaction.
  - A new `reviewed` filter on `GET /`.
- `config/auditActions.ts`: new "Workspace monitoring" category with
  `WORKSPACE_ALERT_ACKNOWLEDGED` and `WORKSPACE_ALERTS_BULK_ACKNOWLEDGED`.
  Also added to `routes/docs.ts` CATEGORY_ORDER and to the `apiDocs/rest-api.md` Changelog.
- `frontend/src/pages/Home.jsx` (new):
  - Greeting with a date and week kicker.
  - Your next step, Vault health dial + tiles, Most accessed.
  - My requests and Coming up.
  - Staff only: Needs you, This week (`#loop`) and Your approvals; admins also get the per-approver table.
  - Admin only: the admin tiles.
- Kit: `NextStep.jsx` (new) and `LoopSlot` (in `LoopRing.jsx`), both exported and both shown in `/dev/kit`.
- `frontend/src/lib/loop.js` (new): `useLoop`, `publishLoop`, and the once-a-week "Week complete" pop.
- Shell:
  - `nav.js`: Home is first in Workspace.
  - `Sidebar.jsx`: the loop slot in the foot.
  - Follow-up (user, same day): the green per-item nav checks the plan
    called for were built and then removed, because the user found them
    cluttered. The ring and the Home "This week" card are the only places
    the loop shows.
- `App.jsx`: `/home` route. `/` and the role-guard fallback now go to `/home`. `LegalLayout` back goes to `/home`.
- `WorkspaceActivity.jsx`:
  - An "N flagged events to review" bar with Show them / Acknowledge all.
  - A per-card Acknowledge button, or "Acknowledged <date>".
  - A "Flagged, not acknowledged" filter.
- `ManageConsole.jsx`: removed the "Avg Vault Health" tile (a second, differently computed health %).
- `styles/orkavault.css`: Phase 9 block (Home spacing). `ARCHITECTURE.md` updated.

## Notes / gotchas
- **Prod deploy:** `prisma db push` adds two indexes, two nullable columns
  and one table. All additive, so there should be no data-loss prompt.
- **Loop rules:**
  - Weeks start Monday 00:00 UTC.
  - A step is recorded the first time it's true in a week and never un-checks.
  - Managers have 3 steps and admins 4.
  - A manager with no Collections gets no ring.
  - The ring follows the previewed role (UX); the numbers are always the real role's.
- **Workspace alerts:** every flagged event from before Phase 9 starts as
  open. An admin's step stays unchecked until they use Acknowledge all once.
- **Number placement:** no number appears twice on Home.
  - Pending approvals and oldest age are in Needs you only (Your approvals doesn't repeat them).
  - Weak passwords are in Needs you, not in the hero tiles.
- **New browser storage key:** `orka.loop.weekDone` (localStorage,
  functional, holds a date only). The Cookie notice may want to list it
  (Settings → Content).
- **Not built:**
  - Plan §3 says ManageConsole should keep only its charts. Only the conflicting health tile was removed; the rest waits for Phase 10's restyle.
  - "Most accessed" covers only what's still within audit retention.
- **CEO confirmation still open (R6/R7):** the headline number and the loop steps.

## Verify
- Sandbox:
  - `prisma generate` and backend `tsc --noEmit` are clean.
  - All 12 changed frontend files pass the TS-parse/import/icon-key check (scratch script).
  - There's no DB here, so nothing ran end to end.
- On Windows (DB):
  - Each role's Home loads.
  - A reveal shows up in Most accessed.
  - A manager sees only their Collections and their own decisions.
  - Loop steps check, and stay checked after a new pending request arrives.
  - Acknowledge and Acknowledge all write audit rows and tick the admin's 4th step.
  - Sign-in lands on `/home`.
