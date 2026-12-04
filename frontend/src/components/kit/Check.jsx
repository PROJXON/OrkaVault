import React from "react";

/* Checkbox (COMPONENTS 13). Controlled: `checked` + `onChange(next)`. */
export default function Check({ label, checked = false, onChange, disabled, className = "", ...rest }) {
  return (
    <label className={`ok-check ${className}`}>
      <input type="checkbox" checked={!!checked} disabled={disabled} onChange={(e) => onChange?.(e.target.checked)} {...rest} />
      <span>{label}</span>
    </label>
  );
}
