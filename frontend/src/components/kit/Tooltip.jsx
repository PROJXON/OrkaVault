import { useEffect } from "react";

/*
 * Tooltip layer (COMPONENTS 33; plan R12): mount ONCE (App.jsx). Any element
 * with `data-tip="…"` gets the DS's raised white tooltip after 400 ms on
 * hover, and on keyboard focus (:focus-visible). Escape hides it. The text
 * is linked with aria-describedby while shown. Never use a native `title`.
 *
 * It also gives every `.scroll-area` its `.is-scrolling` class while it
 * scrolls (the DS's transparent-until-used scrollbar), which orka-v2.js's
 * init() did.
 *
 * `data-tip-collapsed="…"` (the DS's sidebar attribute) is a tooltip only
 * while the sidebar is the collapsed rail (`.app.nav-collapsed`), where the
 * labels are hidden; open, the label is already on screen.
 */
const DELAY = 400;

const tipText = (t) =>
  t.getAttribute("data-tip") ||
  (t.closest(".app.nav-collapsed") ? t.getAttribute("data-tip-collapsed") : null);

export default function TooltipLayer() {
  useEffect(() => {
    let tipEl = null;
    let owner = null;
    let timer = null;
    let pending = null;

    const hide = () => {
      clearTimeout(timer);
      pending = null;
      if (owner) owner.removeAttribute("aria-describedby");
      if (tipEl) tipEl.remove();
      tipEl = null;
      owner = null;
    };

    const target = (node) => {
      const t = node?.closest?.("[data-tip],[data-tip-collapsed]");
      if (!t || !tipText(t)) return null;
      return t;
    };

    const show = (t) => {
      hide();
      pending = t;
      timer = setTimeout(() => {
        pending = null;
        if (!t.isConnected) return;
        tipEl = document.createElement("div");
        tipEl.className = "ok-tip";
        tipEl.id = "okTip";
        tipEl.setAttribute("role", "tooltip");
        tipEl.textContent = tipText(t);
        document.body.appendChild(tipEl);
        const r = t.getBoundingClientRect();
        const w = tipEl.offsetWidth;
        const h = tipEl.offsetHeight;
        let x = r.left + r.width / 2 - w / 2;
        let y = r.bottom + 8;
        if (t.closest(".app.nav-collapsed .sidenav")) {
          // On the rail the label sits beside the icon, not under it.
          x = r.right + 10;
          y = r.top + r.height / 2 - h / 2;
        } else if (y + h > window.innerHeight - 4) y = r.top - h - 8;
        x = Math.max(4, Math.min(x, window.innerWidth - w - 4));
        tipEl.style.left = `${Math.round(x)}px`;
        tipEl.style.top = `${Math.round(Math.max(4, y))}px`;
        owner = t;
        t.setAttribute("aria-describedby", "okTip");
      }, DELAY);
    };

    const onOver = (e) => {
      const t = target(e.target);
      if (t && t !== owner && t !== pending) show(t);
    };
    const onOut = (e) => {
      const t = target(e.target);
      if (t && !t.contains(e.relatedTarget)) hide();
    };
    const onFocusIn = (e) => {
      const t = target(e.target);
      if (t && e.target.matches?.(":focus-visible")) show(t);
    };
    const onKey = (e) => {
      if (e.key === "Escape") hide();
    };

    const scrollTimers = new WeakMap();
    const onScroll = (e) => {
      const el = e.target;
      if (!el?.classList?.contains("scroll-area")) return;
      el.classList.add("is-scrolling");
      clearTimeout(scrollTimers.get(el));
      scrollTimers.set(el, setTimeout(() => el.classList.remove("is-scrolling"), 700));
    };

    document.addEventListener("mouseover", onOver);
    document.addEventListener("mouseout", onOut);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", hide);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", hide);
    document.addEventListener("scroll", onScroll, true);
    return () => {
      hide();
      document.removeEventListener("mouseover", onOver);
      document.removeEventListener("mouseout", onOut);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", hide);
      document.removeEventListener("scroll", onScroll, true);
    };
  }, []);
  return null;
}
