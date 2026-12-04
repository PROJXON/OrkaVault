import React from "react";
import ChipIcon from "./ChipIcon";
import Btn from "./Btn";

/*
 * Empty state (DS states): names the reason in one line and offers the fix.
 *   <Empty icon="ui.filter" text="No credentials match these filters."
 *          action={{ label: "Clear filters", icon: "ui.close", onClick }} />
 */
export default function Empty({ icon = "ui.inbox", text, action, tone = "neutral", className = "" }) {
  return (
    <div className={`ok-empty ${className}`}>
      <ChipIcon icon={icon} tone={tone} />
      <p>{text}</p>
      {action && (
        <Btn kind="tonal" icon={action.icon} onClick={action.onClick}>
          {action.label}
        </Btn>
      )}
    </div>
  );
}
