import React from "react";
import Icon from "./Icon";

/* Tag (COMPONENTS 9): a quiet label for a type or a layer. Not a button. */
export default function Tag({ children, icon, tone = "neutral", className = "" }) {
  return (
    <span className={`ok-tag tone-${tone} ${className}`}>
      {icon && <Icon name={icon} size={12} />}
      {children}
    </span>
  );
}
