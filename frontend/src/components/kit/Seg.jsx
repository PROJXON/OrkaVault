import React, { useRef } from "react";
import Icon from "./Icon";

/*
 * Segmented control (COMPONENTS 14), for views and horizons.
 * items: [{ value, label, icon }]; controlled by `value` + `onChange(value)`.
 * `iconsOnly` hides labels (they become aria-label + tooltip).
 * Keyboard: Tab reaches the selected segment; Left/Right/Home/End move and
 * select (roving tabindex).
 */
export default function Seg({ items, value, onChange, iconsOnly = false, label, className = "" }) {
  const ref = useRef(null);
  const idx = Math.max(0, items.findIndex((it) => it.value === value));

  const onKeyDown = (e) => {
    const n = items.length;
    let next = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (idx + 1) % n;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (idx - 1 + n) % n;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = n - 1;
    if (next == null) return;
    e.preventDefault();
    onChange?.(items[next].value);
    ref.current?.querySelectorAll("button")[next]?.focus();
  };

  return (
    <div ref={ref} className={`ok-seg ${iconsOnly ? "icons" : ""} ${className}`} role="group" aria-label={label} onKeyDown={onKeyDown}>
      {items.map((it, i) => (
        <button
          key={it.value}
          type="button"
          aria-pressed={i === idx}
          tabIndex={i === idx ? 0 : -1}
          aria-label={iconsOnly ? it.label : undefined}
          data-tip={iconsOnly ? it.label : undefined}
          disabled={it.disabled}
          onClick={() => onChange?.(it.value)}
        >
          {it.icon && <Icon name={it.icon} size={14} />}
          {!iconsOnly && <span className="lbl">{it.label}</span>}
        </button>
      ))}
    </div>
  );
}
