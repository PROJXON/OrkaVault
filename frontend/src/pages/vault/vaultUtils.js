import { meetsClearance } from "../../lib/clearance";
import { isNote } from "../../lib/entryTypes";

// Shared display helpers for the Vault panes (Phase 8). The access rules
// here only decide what the UI offers; the server enforces every one of
// them again on reveal/request (R14).

export const formatPlatformType = (type) => {
  const map = { THIRD_PARTY: "Third party", GOOGLE_WORKSPACE: "Google Workspace" };
  return map[type] || String(type || "").replace(/_/g, " ");
};

export const formatRequestType = (type) => {
  const map = { VIEW_90S: "Single view (90 s)", TEMP_24H: "Temporary (24 h)", ONGOING: "Ongoing" };
  return map[type] || String(type || "").replace(/_/g, " ");
};

export const formatRefreshCycle = (cycle) => {
  const map = {
    MONTHLY: "Monthly",
    FOUR_MONTHS: "Every 4 months",
    SIX_MONTHS: "Every 6 months",
    ANNUALLY: "Annually",
    MANUAL: "Manual only",
  };
  return map[cycle] || cycle || "—";
};

export const formatDate = (d) => (d ? new Date(d).toLocaleDateString() : "—");

// Entry-type icon chip (icon-map keys) for rows, tiles and heads.
export const entryIcon = (account) => (isNote(account) ? "object.note" : "ui.key");
export const entryTone = (account) => (isNote(account) ? "insight" : "brand");

export const hasSufficientClearance = (user, account) =>
  user.role === "ADMIN" || meetsClearance(user.clearanceLevel, account.requiredClearance);

export const hasDirectAccess = (user, account) => {
  if (user.role === "ADMIN") return true;
  if (!hasSufficientClearance(user, account)) return false;
  if (user.role === "MANAGER" && account.collectionId) {
    return !!user.managedCollections?.some((c) => c.id === account.collectionId);
  }
  return false;
};

// The catalog's status icon (Status kinds) and its hover label.
// `latestRequest`: the viewer's newest request for this entry, if any.
export function accessState(user, account, latestRequest) {
  if (!hasSufficientClearance(user, account)) return { key: "clearance", kind: "todo", label: "Above your clearance" };
  if (hasDirectAccess(user, account)) return { key: "direct", kind: "done", label: "You have access" };
  if (account.hasGrant) return { key: "grant", kind: "done", label: "Access granted" };
  if (latestRequest?.status === "PENDING") return { key: "pending", kind: "progress", label: "Request pending" };
  if (latestRequest?.status === "APPROVED") return { key: "expired", kind: "attention", label: "Access expired" };
  return { key: "none", kind: "todo", label: "No access" };
}

export function getGrantExpirationInfo(grantExpiresAt) {
  if (!grantExpiresAt) return null;
  const msRemaining = new Date(grantExpiresAt).getTime() - Date.now();
  if (msRemaining <= 0) return { expired: true, text: "Access expired" };

  const totalSecs = Math.floor(msRemaining / 1000);
  const hours = Math.floor(totalSecs / 3600);
  const minutes = Math.floor((totalSecs % 3600) / 60);
  const seconds = totalSecs % 60;

  // Seconds are always shown: VaultPage re-renders every second so the
  // countdown visibly moves.
  let text;
  if (hours > 0) text = `${hours}h ${minutes}m ${seconds}s remaining`;
  else if (minutes > 0) text = `${minutes}m ${seconds}s remaining`;
  else text = `${seconds}s remaining`;
  return { expired: false, text, msRemaining };
}
