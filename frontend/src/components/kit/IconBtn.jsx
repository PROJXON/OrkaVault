import React, { forwardRef } from "react";
import Icon from "./Icon";

/*
 * Icon button (COMPONENTS 11). `label` is required: it becomes the
 * aria-label and the raised tooltip (data-tip; never a native title).
 * `size="sm"` is the 28 px variant. `dot` adds the unread dot.
 */
const IconBtn = forwardRef(function IconBtn(
  { icon, label, size, dot = false, tip, iconSize, type = "button", className = "", children, ...rest },
  ref,
) {
  if (import.meta.env.DEV && !label) console.warn("[kit] IconBtn needs a label");
  return (
    <button
      ref={ref}
      type={type}
      className={["iconbtn", size === "sm" ? "sm" : "", className].filter(Boolean).join(" ")}
      aria-label={label}
      data-tip={tip === false ? undefined : tip || label}
      {...rest}
    >
      <Icon name={icon} size={iconSize || (size === "sm" ? 16 : 18)} />
      {dot && <span className="dot" aria-hidden="true" />}
      {children}
    </button>
  );
});

export default IconBtn;
