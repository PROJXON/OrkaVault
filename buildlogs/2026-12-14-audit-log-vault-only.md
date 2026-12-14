# Audit log records only OrkaVault events (Phase 11g)
Date: 2026-12-14

## Why
The user asked that OrkaVault's audit log keep only what happens in
OrkaVault, plus Google Workspace activity. OrkaAuth 41 (live) now records
sign-in, sign-out, webhook delivery and role-change refusals in OrkaAuth's
own log, and OrkaSecurity reads those through OrkaAuth's `audit:read` API
(docs in OrkaAuth 42). Plan: `plan/phase-11g-audit-log-vault-only.md`.

## Changed (no schema change; old rows kept)
- `config/auditActions.ts`: removed `ORKAAUTH_SIGNIN_SUCCESS`,
  `ORKAAUTH_SIGNIN_REFUSED`, `ORKAAUTH_SIGNOUT`, `ORKAAUTH_WEBHOOK_APPLIED`,
  `ORKAAUTH_WEBHOOK_REJECTED` and `ORKAAUTH_ROLE_CHANGE_REFUSED`.
  `USER_DEACTIVATED` gained a `via` metadata note.
- `routes/orkaauth.ts`: no audit writes. A refused callback logs
  `orkaauth.signin.refused` (reason) to the console. Redirects and the
  sign-in limiter are unchanged. `knownUserId` and the `prisma` import went
  with the audit writes.
- `services/orkaauthWebhook.ts`: no `ORKAAUTH_WEBHOOK_*` rows. Rejections
  only log to the console, so the 100-per-hour cap went too. A
  `user.offboarded` delivery writes `USER_DEACTIVATED`
  `{targetUserId, targetEmail, grantsRevoked, via: "orkaauth"}` in the same
  transaction.
- `services/orkaauthRoles.ts`: the refusal audit write was removed; the
  error messages are the same.
- `apiDocs/rest-api.md`: "Audit actions" now covers scope, says removed
  actions leave the catalog, and points to OrkaAuth's Audit API. Changelog
  entry added. `ARCHITECTURE.md`: the AuditLog model note covers scope; the
  `/api/auth`, `/api/auth/orkaauth`, `/api/users`, `orkaauthRoles` and
  `orkaauthWebhook` rows were updated.

## Judgment calls
- Offboarding still writes a row. It revokes OrkaVault access grants, which
  is a change to OrkaVault data. It reuses the `USER_DEACTIVATED` row that a
  manual deactivation writes, so the record isn't lost. The other webhook
  types only cut sessions, so they write nothing here.
- Plain console lines replace the audit rows for refused sign-ins and
  rejected webhooks. Some of those failures happen only on OrkaVault's side
  (stale state, bad token, email in use), so OrkaAuth can't see them; the
  log line keeps an operator signal without an audit row.
- `USER_ROLE_CHANGED` keeps `via: "orkaauth"`. The change is still an admin
  action taken in OrkaVault and is still audited here.
- The plan named `orkaauthSession.ts`, but that file had no audit writes.
  The webhook writes were in `orkaauthWebhook.ts`.

## Verified
- `tsc --noEmit` (backend): clean.
- grep: the removed action names now appear only in the rest-api.md
  changelog history.
- The Audit page puts actions it doesn't know under "Other" with the raw
  action name. The external API returns the rows as stored.
- Left for the user: after deploying, sign in and out through OrkaAuth.
  Check that OrkaVault has no new `ORKAAUTH_*` rows and that the matching
  rows appear in the OrkaAuth console audit log.
