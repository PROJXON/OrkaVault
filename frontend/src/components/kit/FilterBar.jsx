import React from "react";
import Chips from "./Chips";
import Seg from "./Seg";

/*
 * Filter bar (COMPONENTS 16): one per page, right-aligned, one height, one
 * order: pills (dropdown triggers, passed as nodes) · divider · chips with
 * counts · one segmented control · actions.
 *  pills: ReactNode (e.g. Menu triggers)
 *  chips: { items, selected, onToggle } (see Chips)
 *  seg:   { items, value, onChange, iconsOnly, label } (see Seg)
 *  actions: ReactNode
 */
export default function FilterBar({ pills, chips, seg, actions, className = "" }) {
  const hasPills = React.Children.count(pills) > 0;
  const hasChips = !!chips?.items?.length;
  return (
    <div className={`ok-filterbar ${className}`}>
      {pills}
      {hasPills && hasChips && <span className="div" aria-hidden="true" />}
      {hasChips && <Chips {...chips} />}
      {seg && <Seg {...seg} />}
      {actions}
    </div>
  );
}
