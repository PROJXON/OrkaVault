import React from "react";
import Icon from "./Icon";

/*
 * Facts list (COMPONENTS 21, `dl`): icon · label · value.
 * rows: [{ icon, label, value }] — value is any node.
 */
export default function Facts({ rows, className = "" }) {
  return (
    <dl className={`ok-dl ${className}`}>
      {rows.map((r) => (
        <React.Fragment key={r.label}>
          <dt>
            {r.icon && <Icon name={r.icon} size={14} />}
            {r.label}
          </dt>
          <dd>{r.value}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}
