import { useEffect, useRef } from "react";

/*
 * Shared overlay behaviour for Popout and Confirm (COMPONENTS 31–32):
 *  - focus moves in on open: [data-autofocus], else the first field in the
 *    body, else the footer's filled button, else the first button — never
 *    the X (DS overlay());
 *  - Tab / Shift+Tab stay inside (focus trap);
 *  - Escape calls onClose;
 *  - focus returns to the opener on close;
 *  - the page behind doesn't scroll.
 * Overlays stack (a Confirm over a Popout): only the top one reacts to keys.
 */
const stack = [];
const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export default function useOverlay(open, ref, onClose) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    const el = ref.current;
    if (!el) return undefined;
    const opener = document.activeElement;
    const token = {};
    stack.push(token);

    const first =
      el.querySelector("[data-autofocus]") ||
      el.querySelector('.body input:not([type="checkbox"]):not([disabled]),.body textarea:not([disabled]),.body select:not([disabled])') ||
      el.querySelector("footer .ok-btn.filled:not([disabled])") ||
      el.querySelector("footer button:not([disabled])") ||
      el.querySelector(FOCUSABLE);
    (first || el).focus({ preventScroll: true });

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKey = (e) => {
      if (stack[stack.length - 1] !== token) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        closeRef.current?.();
        return;
      }
      if (e.key !== "Tab") return;
      const list = Array.from(el.querySelectorAll(FOCUSABLE)).filter((n) => n.offsetParent !== null || n === document.activeElement);
      if (!list.length) {
        e.preventDefault();
        return;
      }
      const a = list[0];
      const z = list[list.length - 1];
      if (e.shiftKey && (document.activeElement === a || !el.contains(document.activeElement))) {
        e.preventDefault();
        z.focus();
      } else if (!e.shiftKey && (document.activeElement === z || !el.contains(document.activeElement))) {
        e.preventDefault();
        a.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);

    return () => {
      document.removeEventListener("keydown", onKey, true);
      const i = stack.indexOf(token);
      if (i >= 0) stack.splice(i, 1);
      if (!stack.length) document.body.style.overflow = prevOverflow;
      if (opener && typeof opener.focus === "function" && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, [open, ref]);
}
