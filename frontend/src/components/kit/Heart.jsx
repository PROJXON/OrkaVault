import React from "react";
import Icon from "./Icon";

/*
 * Heart (COMPONENTS 7; R8: hearts = the existing favorites). Controlled:
 * the parent owns `on` and does the API call in `onChange(next)`. The click
 * doesn't bubble, so a heart inside a selectable row doesn't select it.
 */
export default function Heart({ on = false, label = "Favorite", onChange, disabled, className = "" }) {
  return (
    <button
      type="button"
      className={`ok-heart ${className}`}
      aria-pressed={!!on}
      aria-label={label}
      data-tip={on ? "Remove from favorites" : "Add to favorites"}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange?.(!on);
      }}
    >
      <Icon name="ui.heart" />
    </button>
  );
}
