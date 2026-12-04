import React from "react";
import Icon from "./Icon";

/*
 * Progress bar (COMPONENTS 37): a plain bar with its label and value, for
 * setup, import, section completion. (The Dial is for the headline number.)
 * tone: "" (brand) | "good".
 */
export default function Progress({ value, label, icon, display, tone = "", className = "" }) {
  const v = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  return (
    <div className={`ok-progrow ${className}`}>
      {label && (
        <>
          <span>
            {icon && <><Icon name={icon} size={14} /> </>}
            {label}
          </span>
          <b>{display != null ? display : `${v}%`}</b>
        </>
      )}
      <div className={`ok-prog ${tone}`} role="progressbar" aria-label={label || "Progress"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={v}>
        <i style={{ width: `${v}%` }} />
      </div>
    </div>
  );
}
