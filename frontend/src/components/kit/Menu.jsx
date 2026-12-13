import React, { useEffect, useId, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import Icon from "./Icon";

/*
 * Menu (COMPONENTS 33): a raised white list under its trigger.
 *
 *   <Menu
 *     trigger={(p) => <IconBtn icon="ui.more" label="More actions" {...p} />}
 *     items={[{ label: "Edit", icon: "ui.edit", onSelect }, "-", { label: "Delete", icon: "ui.trash", danger: true, onSelect }]}
 *   />
 *
 * `trigger` gets the props to spread (onClick, aria-haspopup, aria-expanded,
 * aria-controls, ref). Keyboard: Enter/Space/ArrowDown on the trigger opens
 * and focuses the first item; Up/Down/Home/End move; Escape closes and
 * returns focus to the trigger; Tab closes. Outside clicks close.
 * align: "right" (default, the DS) | "left".
 * header: optional node above the items (e.g. the profile menu's name/email).
 * An item with `checked: true|false` is a menuitemcheckbox and shows a check
 * on the right while on (Phase 7: Match system theme, Accessibility mode).
 * An item with `href` is a real link (<a role="menuitem">), so middle-click,
 * "copy link" and screen readers treat it as one; `external: true` adds a
 * trailing leave-the-app icon. `{ heading: "Text" }` is a non-focusable group
 * label (Phase 11d: the OrkaAuth account group).
 */
const ITEM_SEL = '[role="menuitem"]:not([disabled]),[role="menuitemcheckbox"]:not([disabled])';

export default function Menu({ trigger, items, align = "right", label, header, className = "" }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const btn = useRef(null);
  const list = useRef(null);
  const menuId = useId();

  const itemsEls = () => Array.from(list.current?.querySelectorAll(ITEM_SEL) || []);
  const close = (refocus) => {
    setOpen(false);
    if (refocus) btn.current?.focus();
  };

  useEffect(() => {
    if (!open) return undefined;
    itemsEls()[0]?.focus();
    const onDown = (e) => {
      if (!wrap.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const onMenuKey = (e) => {
    const els = itemsEls();
    const i = els.indexOf(document.activeElement);
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      els[(i + 1) % els.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      els[(i - 1 + els.length) % els.length]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      els[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      els[els.length - 1]?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  const triggerProps = {
    ref: btn,
    onClick: () => setOpen((o) => !o),
    onKeyDown: (e) => {
      if (e.key === "ArrowDown" && !open) {
        e.preventDefault();
        setOpen(true);
      }
    },
    "aria-haspopup": "menu",
    "aria-expanded": open,
    "aria-controls": open ? menuId : undefined,
  };

  return (
    <span className={`ok-anchor ${className}`} ref={wrap}>
      {trigger(triggerProps)}
      {open && (
        <div
          id={menuId}
          ref={list}
          className={`ok-menu ${align === "right" ? "right" : ""}`}
          style={align === "left" ? { left: 0, top: "calc(100% + 8px)" } : undefined}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
        >
          {header}
          {items.map((it, i) => {
            if (it === "-") return <hr key={`sep-${i}`} />;
            if (it.heading)
              return (
                <div key={`h-${it.heading}`} className="ov-menu-heading" role="presentation">
                  {it.heading}
                </div>
              );
            if (it.href)
              return (
                <a
                  key={it.label}
                  href={it.href}
                  role="menuitem"
                  tabIndex={-1}
                  onClick={() => setOpen(false)}
                >
                  {it.icon && <Icon name={it.icon} />}
                  {it.label}
                  {it.external && (
                    <Icon name={ExternalLink} size={14} style={{ marginLeft: "auto", color: "var(--text-secondary)" }} />
                  )}
                </a>
              );
            const checkable = typeof it.checked === "boolean";
            return (
              <button
                key={it.label}
                type="button"
                role={checkable ? "menuitemcheckbox" : "menuitem"}
                aria-checked={checkable ? it.checked : undefined}
                tabIndex={-1}
                disabled={it.disabled}
                style={it.danger ? { color: "var(--error-text)" } : undefined}
                onClick={() => {
                  close(true);
                  it.onSelect?.();
                }}
              >
                {it.icon && <Icon name={it.icon} />}
                {it.label}
                {checkable && it.checked && (
                  <Icon name="status.check" size={14} style={{ marginLeft: "auto", color: "var(--brand)" }} />
                )}
              </button>
            );
          })}
        </div>
      )}
    </span>
  );
}
