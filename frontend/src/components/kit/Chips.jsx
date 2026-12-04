import React from "react";
import Icon from "./Icon";

/*
 * Filter chips (COMPONENTS 15). items: [{ value, label, icon, tone, n }].
 * `selected`: the pressed values (array). `onToggle(value)`.
 * A zero count is muted (disabled), never hidden — unless the chip is
 * pressed, so a selected filter can always be cleared.
 */
export default function Chips({ items, selected = [], onToggle, className = "" }) {
  return (
    <>
      {items.map((c) => {
        const on = selected.includes(c.value);
        return (
          <button
            key={c.value}
            type="button"
            className={["ok-chip", c.tone ? `tone-${c.tone}` : "", className].filter(Boolean).join(" ")}
            aria-pressed={on}
            disabled={c.n === 0 && !on}
            onClick={() => onToggle?.(c.value)}
          >
            {c.icon && <Icon name={c.icon} size={14} />}
            {c.label}
            {c.n != null && <span className="n">{c.n}</span>}
          </button>
        );
      })}
    </>
  );
}
