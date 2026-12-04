import React from "react";

/*
 * Switch (COMPONENTS 13): role="switch", `label` is its accessible name.
 * Controlled: `on` + `onChange(next)`. With `showLabel` the label is also
 * drawn next to it, and clicking the text toggles it too.
 */
export default function Toggle({ label, on = false, onChange, disabled, showLabel = false, className = "", ...rest }) {
  const sw = (
    <button
      type="button"
      className={`ok-switch ${showLabel ? "" : className}`}
      role="switch"
      aria-checked={!!on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange?.(!on)}
      {...rest}
    />
  );
  if (!showLabel) return sw;
  return (
    <span className={`ok-row-flex ${className}`}>
      {sw}
      <span aria-hidden="true" onClick={() => !disabled && onChange?.(!on)} style={{ cursor: disabled ? "default" : "pointer" }}>
        {label}
      </span>
    </span>
  );
}
