import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "./Icon";

/*
 * Pop badge (COMPONENTS 34; plan R10): replaces toasts. One at a time,
 * centered, 1.4 s, coloured by what happened. Only removals keep Undo (4 s).
 * A failure also shows in place (the page's own error line); the pop is the
 * extra signal, not the only one.
 *
 *   const pop = usePop();
 *   pop("Saved");                                   // kind "done"
 *   pop("Link copied", { kind: "info" });
 *   pop("Couldn't save", { kind: "failed" });
 *   pop("Removed from favorites", { kind: "removed", onUndo: () => … });
 *
 * Mount <PopProvider> once (App.jsx). The text is also announced through a
 * polite live region.
 */
const KINDS = {
  done: { cls: "good", icon: "status.check" },
  info: { cls: "info", icon: "ui.info" },
  failed: { cls: "bad", icon: "ui.close" },
  removed: { cls: "neutral", icon: "ui.undo" },
};
const PopContext = createContext(null);

export function PopProvider({ children }) {
  const [current, setCurrent] = useState(null);
  const [live, setLive] = useState("");
  const timer = useRef(null);
  const seq = useRef(0);

  const dismiss = useCallback(() => {
    clearTimeout(timer.current);
    setCurrent(null);
  }, []);

  const pop = useCallback((text, opts = {}) => {
    const kind = KINDS[opts.kind] ? opts.kind : "done";
    const undo = kind === "removed" && typeof opts.onUndo === "function" ? opts.onUndo : null;
    seq.current += 1;
    clearTimeout(timer.current);
    setCurrent({ id: seq.current, text, kind, icon: opts.icon, undo });
    setLive(text);
    timer.current = setTimeout(() => setCurrent(null), undo ? 4000 : opts.ms || 1400);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  const k = current && KINDS[current.kind];
  return (
    <PopContext.Provider value={pop}>
      {children}
      {createPortal(
        <>
          <div className="ok-sr" aria-live="polite" role="status">{live}</div>
          {current && (
            <div key={current.id} className={`ok-pop ${k.cls}`}>
              <span className="c"><Icon name={current.icon || k.icon} size={18} /></span>
              <span>{current.text}</span>
              {current.undo && (
                <button
                  type="button"
                  className="ok-btn text sm"
                  onClick={() => {
                    const fn = current.undo;
                    dismiss();
                    fn();
                  }}
                >
                  <span>Undo</span>
                </button>
              )}
            </div>
          )}
        </>,
        document.body,
      )}
    </PopContext.Provider>
  );
}

export function usePop() {
  const ctx = useContext(PopContext);
  if (!ctx) throw new Error("usePop() needs <PopProvider> (mounted in App.jsx)");
  return ctx;
}
