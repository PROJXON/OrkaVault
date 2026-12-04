import React from "react";
import { ICONS, BY_NAME } from "./iconMap";

/*
 * Icon (COMPONENTS 1). `name` is one of:
 *  - an icon-map key: "ui.add", "status.done", or a bare name ("add", "done");
 *  - a Lucide component (e.g. `Trash2` imported from lucide-react), for
 *    icons the DS map doesn't name.
 * Sizes 12/14/16/18/20/24/32 map to the DS .ok-ico size classes.
 * Decorative by default (aria-hidden); pass `label` to make it an image.
 */
const SIZES = { 12: "s12", 14: "s14", 18: "s18", 20: "s20", 24: "s24", 32: "s32" };

export function resolveIcon(name) {
  if (!name) return null;
  if (typeof name !== "string") return name;
  return ICONS[name] || ICONS[BY_NAME[name]] || null;
}

export default function Icon({ name, size = 16, label, className = "", ...rest }) {
  const Comp = resolveIcon(name);
  const cls = ["ok-ico", SIZES[size] || "", className].filter(Boolean).join(" ");
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": true };
  if (!Comp) {
    // Unknown key: the DS draws a plain circle so a typo is visible, not blank.
    if (import.meta.env.DEV && name) console.warn(`[kit] Unknown icon "${String(name)}"`);
    return (
      <svg className={cls} viewBox="0 0 24 24" {...a11y} {...rest}>
        <circle cx="12" cy="12" r="9" />
      </svg>
    );
  }
  return <Comp className={cls} strokeWidth={2} {...a11y} {...rest} />;
}
