// App identity for the About panel (Phase 7) and anywhere else that shows it.
// APP_VERSION comes from frontend/package.json via Vite `define` (vite.config.js).
// DS_VERSION is the vendored OrkaOS Design System; keep it in step with
// src/styles/orkaos-v2/VERSION.md when the DS files are re-copied (plan R15).

/* global __APP_VERSION__ */
export const APP_NAME = "OrkaVault";
export const APP_VERSION = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "dev";
export const DS_VERSION = "2.5.1";

/** "V1.4" from "1.4.2"; anything that isn't a version (e.g. "dev") as is. */
export const versionPill = (v = APP_VERSION) => {
  const m = /^(\d+)\.(\d+)/.exec(String(v));
  return m ? `V${m[1]}.${m[2]}` : String(v);
};

// The About panel (Phase 7 §4, DS V20). Not policy text, so it's a constant
// here rather than admin-editable content (the Phase 4b rule covers banners
// and policies only). Icons are added by components/shell/AboutPanel.jsx.
export const ABOUT = {
  what:
    "OrkaVault is where PROJXON keeps the passwords and logins teams share. " +
    "Nobody keeps a copy: you ask for time-limited access, a Manager or Admin approves it, " +
    "and every reveal is recorded.",
  chain: ["Request", "Approve", "Reveal", "Rotate"],
  steps: [
    "Find the entry in the Vault: search at the top, or browse the catalog.",
    "Choose Request access, pick how long you need it, and say why.",
    "The bell tells you when it's approved. Open the entry to reveal or copy it before the time runs out.",
    "Access ends by itself. Managers rotate passwords when they're due or weak.",
  ],
  places: [
    ["Vault", "Every entry you can see, with its health."],
    ["My requests", "What you've asked for and where it stands."],
    ["Manage", "Approvals, collections, users, health and audit (Managers and Admins)."],
    ["The bell", "Approvals, denials and rotation reminders."],
    ["Profile", "Your MFA devices and the agreements you've accepted."],
  ],
};
