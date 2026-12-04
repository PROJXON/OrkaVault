import React, { createContext, useCallback, useContext, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import ChipIcon from "./ChipIcon";
import Btn from "./Btn";
import useOverlay from "./useOverlay";

/*
 * Confirm modal (COMPONENTS 32; plan R11): only for destructive actions.
 * It names the object — `Delete "Q4 roadmap"?` — and the SAFE button has
 * focus, so Enter never destroys anything by accident.
 *
 *  open, onCancel, onConfirm
 *  verb      "Delete", "Revoke", "Remove" … (also the danger button's label)
 *  action    the danger button's label when it differs from `verb`
 *            (verb "Discard draft of" → action "Discard")
 *  object    the thing's name, shown in quotes
 *  text      one line on the consequence (default "This can't be undone.")
 *  keepLabel the safe button (default "Keep it")
 *  busy      shows the loader on the danger button while the call runs
 *  icon      the header icon (default trash)
 *  actionDisabled  keeps the danger button off until `children` is
 *            satisfied (e.g. a typed confirmation word; Phase 8 bulk delete)
 */
export default function Confirm({
  open,
  onCancel,
  onConfirm,
  verb = "Delete",
  action,
  object,
  text = "This can’t be undone.",
  keepLabel = "Keep it",
  busy = false,
  icon = "ui.trash",
  actionDisabled = false,
  children,
}) {
  const ref = useRef(null);
  const titleId = useId();
  const cancel = () => {
    if (!busy) onCancel?.();
  };
  useOverlay(open, ref, cancel);
  if (!open) return null;

  return createPortal(
    <div className="ok-scrim" onMouseDown={(e) => e.target === e.currentTarget && cancel()}>
      <div
        ref={ref}
        className="ok-popout ok-modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={`${titleId}-d`}
        tabIndex={-1}
      >
        <header>
          <ChipIcon icon={icon} tone="error" size="lg" />
          <h2 className="ok-h2" id={titleId}>
            {verb}
            {object != null && object !== "" ? <> &ldquo;{object}&rdquo;?</> : "?"}
          </h2>
        </header>
        <div className="body" id={`${titleId}-d`}>
          <p style={{ fontSize: "var(--fs-sm)" }}>{text}</p>
          {children}
        </div>
        <footer>
          <Btn kind="outlined" onClick={cancel} disabled={busy} data-autofocus="1">
            {keepLabel}
          </Btn>
          <Btn kind="danger" icon={icon} loading={busy} disabled={actionDisabled} onClick={onConfirm}>
            {action || verb}
          </Btn>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

/*
 * useConfirm(): the promise form, the 1:1 replacement for window.confirm
 * (plan Phase 6 §4). Mount <ConfirmProvider> once (App.jsx), then:
 *
 *   const confirm = useConfirm();
 *   if (!(await confirm({ verb: "Delete", object: name }))) return;
 *
 * Resolves true on the danger button, false on Keep it / Escape / scrim.
 * The caller does its own work after it resolves, so failures show in place.
 */
const ConfirmContext = createContext(null);

export function ConfirmProvider({ children }) {
  const [req, setReq] = useState(null);
  const confirm = useCallback(
    (opts) =>
      new Promise((resolve) => {
        setReq((prev) => {
          prev?.resolve(false); // a second request cancels the first
          return { ...opts, resolve };
        });
      }),
    [],
  );
  const settle = (v) => {
    req?.resolve(v);
    setReq(null);
  };
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Confirm
        open={!!req}
        verb={req?.verb}
        action={req?.action}
        object={req?.object}
        text={req?.text}
        keepLabel={req?.keepLabel}
        icon={req?.icon}
        onCancel={() => settle(false)}
        onConfirm={() => settle(true)}
      />
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error("useConfirm() needs <ConfirmProvider> (mounted in App.jsx)");
  return ctx;
}
