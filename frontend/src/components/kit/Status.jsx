import React from "react";
import Icon from "./Icon";

/*
 * Status (COMPONENTS 4): icon + colour + label, never colour alone.
 * `iconOnly` hides the label visually but keeps it for screen readers and
 * shows it as the tooltip.
 */
export const STATUS = {
  done: ["status.done", "success", "Done"],
  attention: ["status.attention", "warning", "Needs attention"],
  broken: ["status.broken", "error", "Overdue"],
  progress: ["status.progress", "brand", "In progress"],
  todo: ["status.todo", "neutral", "Not started"],
};

export default function Status({ kind = "todo", label, iconOnly = false, className = "" }) {
  const [icon, tone, fallback] = STATUS[kind] || STATUS.todo;
  const text = label || fallback;
  const cls = ["ok-status", `tone-${tone}`, kind === "todo" ? "todo" : "", iconOnly ? "icon-only" : "", className]
    .filter(Boolean)
    .join(" ");
  return (
    <span className={cls} data-tip={iconOnly ? text : undefined}>
      <Icon name={icon} />
      <span className="lbl">{text}</span>
    </span>
  );
}
