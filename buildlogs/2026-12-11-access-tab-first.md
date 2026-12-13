# Access tab first on vault entries (Phase 11e)
Date: 2026-12-11

## Why
End-users open an entry to get at the credential, so the Access tab (reveal
or request) should be what they see first, not Overview. Requested through
the OrkaAuth triage. Plan: `plan/phase-11e-access-tab-first.md`.

## Changed (frontend only, no backend, no schema)
- `frontend/src/pages/vault/WorkspacePane.jsx`: tab order Access, Overview,
  Activity; the initial tab and the reset on entry change are `"access"`;
  header comment's tab list updated.
- `ARCHITECTURE.md`: Workspace tab list names Access as the default tab.

## Judgment calls
- Every role lands on Access (user confirmed 2026-12-11).
- The Overview hint "open Access to view" and the ADMIN "Access history"
  menu item (jumps to Activity) still read right; left as is. The pane
  title already shows the entry name, so Access-first hides nothing.

## R14 diff review
Only the tab order and default value changed. The `.vault-protected`
container, reveal session, request flow and foot action are untouched.

## Verified
- `WorkspacePane.jsx` served 200 through a VM Vite dev server (Linux rolldown
  binding loaded from the session scratchpad via `NODE_PATH`; repo untouched).
- Left for the user: open an entry and switch entries on Windows; Access
  shows first, and a user without access sees the Request button.
