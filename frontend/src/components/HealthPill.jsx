import React from "react";
import { Tag } from "./kit";

// A password-health label (WEAK / MEDIUM / STRONG / SSO) as a kit Tag: icon +
// colour + word, never colour alone (Phase 11: replaces the old .health-tag).
const TONE = {
  WEAK: ["error", "status.broken"],
  MEDIUM: ["warning", "status.attention"],
  STRONG: ["success", "status.done"],
  SSO: ["brand", "ui.key"],
};

export default function HealthPill({ label }) {
  const [tone, icon] = TONE[label] || TONE.MEDIUM;
  const word = label ? label.charAt(0) + label.slice(1).toLowerCase() : "";
  return (
    <Tag tone={tone} icon={icon}>
      {label === "SSO" ? "SSO" : word}
    </Tag>
  );
}
