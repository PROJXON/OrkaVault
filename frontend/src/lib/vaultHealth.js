import { isNote } from "./entryTypes";

// The app's headline number (plan R6): Vault health % = the mean health
// score of the LOGIN entries the viewer can see. Secure notes have no
// password, so they're never scored. One helper, used by the Vault
// dashboard and Home (Phase 9), so the number is the same everywhere.
// `accounts` is what GET /api/accounts returned for this viewer.

export function scoredEntries(accounts = []) {
  return accounts.filter((a) => !isNote(a) && typeof a.healthScore === "number");
}

// Returns a whole number 0-100, or null when there's nothing to score
// (the Dial then draws a dash, never "0%").
export function vaultHealth(accounts = []) {
  const scored = scoredEntries(accounts);
  if (!scored.length) return null;
  const sum = scored.reduce((s, a) => s + a.healthScore, 0);
  return Math.round(sum / scored.length);
}

export function weakCount(accounts = []) {
  return scoredEntries(accounts).filter((a) => a.healthLabel === "WEAK").length;
}

// Logins whose next rotation date has passed. Notes and entries without a
// schedule (MANUAL) don't count.
export function rotationDueCount(accounts = [], now = Date.now()) {
  return accounts.filter(
    (a) => !isNote(a) && a.nextRotationDue && new Date(a.nextRotationDue).getTime() <= now,
  ).length;
}
