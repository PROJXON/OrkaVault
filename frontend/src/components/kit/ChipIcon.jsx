import React from "react";
import Icon from "./Icon";

/*
 * Icon chip (COMPONENTS 2): the icon in its meaning colour. `size`:
 *  - undefined: the bare coloured glyph (V18: no pastel tile behind icons);
 *  - "lg" / "tile": the 36 px pastel tile; "xl": 48 px.
 * Tones: brand, neutral, success, warning, error, people, work, knowledge,
 * growth, insight.
 */
export default function ChipIcon({ icon, tone = "neutral", size, iconSize, className = "" }) {
  const cls = ["ok-chipico", `tone-${tone}`, size || "", className].filter(Boolean).join(" ");
  return (
    <span className={cls}>
      <Icon name={icon} size={iconSize || (size === "xl" ? 24 : size ? 18 : 16)} />
    </span>
  );
}
