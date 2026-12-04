import React, { forwardRef } from "react";
import Icon from "./Icon";

/*
 * Button (COMPONENTS 10).
 *  kind: "filled" (one per view) | "tonal" | "outlined" (default) | "text" | "danger"
 *  size: "sm" 30 px | default 36 px | "lg" 42 px
 *  loading: the Orka ring replaces the content but the button keeps its
 *  width; it is disabled and aria-busy while loading.
 *  as: render another element (e.g. react-router's Link) with button styling.
 */
const Btn = forwardRef(function Btn(
  { kind = "outlined", size, icon, iconEnd, loading = false, disabled = false, type = "button", as: As = "button", className = "", children, ...rest },
  ref,
) {
  const cls = ["ok-btn", kind, size || "", loading ? "is-loading" : "", className].filter(Boolean).join(" ");
  const iconSize = size === "sm" ? 14 : 16;
  const isButton = As === "button";
  return (
    <As
      ref={ref}
      className={cls}
      {...(isButton ? { type, disabled: disabled || loading } : { "aria-disabled": disabled || loading || undefined })}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && <span className="ok-loader" aria-hidden="true" />}
      {icon && <Icon name={icon} size={iconSize} />}
      {children != null && children !== false && <span>{children}</span>}
      {iconEnd && <Icon name={iconEnd} size={iconSize} />}
    </As>
  );
});

export default Btn;
