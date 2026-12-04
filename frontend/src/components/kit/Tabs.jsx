import React, { useId, useRef } from "react";
import Icon from "./Icon";

/*
 * Tabs (COMPONENTS 36): views inside one object, an icon on every tab. Not
 * for top-level navigation (that's the sidebar).
 * items: [{ value, label, icon, count }]; controlled by `value` + `onChange`.
 * Keyboard (WAI-ARIA tabs, automatic activation): Left/Right/Home/End move
 * and select; only the selected tab is in the Tab order.
 * Pair each tab with <TabPanel tabs={idBase} value=…> using the same `idBase`.
 */
export default function Tabs({ items, value, onChange, idBase, label, className = "" }) {
  const auto = useId();
  const base = idBase || auto;
  const ref = useRef(null);
  const idx = Math.max(0, items.findIndex((t) => t.value === value));

  const onKeyDown = (e) => {
    const n = items.length;
    let next = null;
    if (e.key === "ArrowRight") next = (idx + 1) % n;
    else if (e.key === "ArrowLeft") next = (idx - 1 + n) % n;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = n - 1;
    if (next == null) return;
    e.preventDefault();
    onChange?.(items[next].value);
    ref.current?.querySelectorAll('[role="tab"]')[next]?.focus();
  };

  return (
    <div ref={ref} className={`ok-tabs ${className}`} role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {items.map((t, i) => (
        <button
          key={t.value}
          type="button"
          className="ok-tab"
          role="tab"
          id={`${base}-tab-${t.value}`}
          aria-controls={`${base}-panel-${t.value}`}
          aria-selected={i === idx}
          tabIndex={i === idx ? 0 : -1}
          onClick={() => onChange?.(t.value)}
        >
          {t.icon && <Icon name={t.icon} />}
          <span>{t.label}</span>
          {t.count != null && <span className="n">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function TabPanel({ idBase, value, children, className = "" }) {
  return (
    <div role="tabpanel" id={`${idBase}-panel-${value}`} aria-labelledby={`${idBase}-tab-${value}`} tabIndex={0} className={className}>
      {children}
    </div>
  );
}
