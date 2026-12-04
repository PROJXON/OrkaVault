import React from "react";

/*
 * Avatar (COMPONENTS 8): initials on a pale team tint. With no `team` key
 * the tint is picked from the name, so the same person always gets the same
 * colour. `size`: "sm" | default | "lg" | "xl". `faded`: can't take new work.
 */
const TEAMS = ["sky", "green", "violet", "teal", "indigo", "amber", "pink", "orange"];

export const initials = (n) =>
  String(n || "")
    .trim()
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0))
    .join("")
    .slice(0, 2)
    .toUpperCase();

function teamFor(name) {
  let h = 0;
  for (const ch of String(name || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TEAMS[h % TEAMS.length];
}

export default function Avatar({ name, team, size, faded = false, className = "" }) {
  const cls = ["ok-av", size || "", faded ? "faded" : "", className].filter(Boolean).join(" ");
  return (
    <span className={cls} style={{ "--ok-team": `var(--ok-team-${team || teamFor(name)})` }} role="img" aria-label={name}>
      {initials(name)}
    </span>
  );
}
