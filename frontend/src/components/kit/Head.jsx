import React from "react";
import ChipIcon from "./ChipIcon";

/* Section head (COMPONENTS 35): icon chip + title + tools on the right. */
export default function Head({ icon, tone = "neutral", title, tools, as: H = "h3", className = "" }) {
  return (
    <header className={`ok-head ${className}`}>
      <ChipIcon icon={icon} tone={tone} />
      <H className="ok-h3">{title}</H>
      {tools && <span className="tools">{tools}</span>}
    </header>
  );
}
