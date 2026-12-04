import React from "react";

/*
 * Health score (COMPONENTS 5): a small ring (default) or bar in
 * green / gold / red, with the number beside it in ink.
 * Thresholds are the DS's: >= 80 good, >= 60 attention, else bad.
 */
export const healthTone = (n) => (n >= 80 ? "success" : n >= 60 ? "warning" : "error");

export default function Health({ value, variant = "ring", className = "" }) {
  const n = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  const tone = healthTone(n);
  const label = `Health ${n} of 100`;
  if (variant === "bar") {
    return (
      <span className={`ok-health bar tone-${tone} ${className}`} role="img" aria-label={label}>
        <span className="hb"><i style={{ width: `${n}%` }} /></span>
        {n}
      </span>
    );
  }
  const c = 2 * Math.PI * 8;
  return (
    <span className={`ok-health tone-${tone} ${className}`} role="img" aria-label={label}>
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <circle className="trk" cx="10" cy="10" r="8" fill="none" strokeWidth="3" />
        <circle className="val" cx="10" cy="10" r="8" fill="none" strokeWidth="3" strokeDasharray={`${((c * n) / 100).toFixed(1)} ${c.toFixed(1)}`} />
      </svg>
      {n}
    </span>
  );
}
