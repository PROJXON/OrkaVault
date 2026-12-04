import React, { useId, useRef } from "react";
import { createPortal } from "react-dom";
import ChipIcon from "./ChipIcon";
import IconBtn from "./IconBtn";
import Btn from "./Btn";
import useOverlay from "./useOverlay";

/*
 * Edit pop-out (COMPONENTS 31): raised, over a light scrim. X top right;
 * the main action bottom right. Focus is trapped and returns to the opener
 * (useOverlay). Escape and a click on the scrim close it.
 *
 *  open, onClose        controlled visibility
 *  title, icon, tone    header (icon chip + title), `hint` under the title
 *  head                 node right of the title (e.g. a form progress bar)
 *  foot                 node left of the footer buttons
 *  wide                 the wide variant (forms)
 *  action / onAction    the filled button (default "Save"); `actionIcon`,
 *                       `actionLoading`, `actionDisabled`, `actionType`
 *                       ("submit" with `onSubmit` makes the body a <form>)
 *  secondary / onSecondary   an outlined button before it
 *  closeOnly            one "Done" button that just closes (DS act:'close')
 *  footer               replaces the whole footer when you need custom buttons
 *  dismissable=false    no scrim-click close (e.g. while saving)
 */
export default function Popout({
  open,
  onClose,
  title,
  icon = "ui.edit",
  tone = "brand",
  hint,
  head,
  foot,
  wide = false,
  children,
  action = "Save",
  actionIcon,
  onAction,
  actionLoading = false,
  actionDisabled = false,
  actionType = "button",
  onSubmit,
  secondary,
  secondaryIcon = "ui.save",
  onSecondary,
  cancelLabel = "Cancel",
  closeOnly = false,
  footer,
  dismissable = true,
  className = "",
}) {
  const ref = useRef(null);
  const titleId = useId();
  useOverlay(open, ref, onClose);
  if (!open) return null;

  const Body = onSubmit ? "form" : "div";
  const bodyProps = onSubmit
    ? { onSubmit: (e) => { e.preventDefault(); onSubmit(e); }, id: `${titleId}-form` }
    : {};

  const defaultFooter = (
    <footer>
      {foot && <span className="foot-x">{foot}</span>}
      {!closeOnly && (
        <Btn kind="text" onClick={onClose}>
          {cancelLabel}
        </Btn>
      )}
      {secondary && (
        <Btn kind="outlined" icon={secondaryIcon} onClick={onSecondary}>
          {secondary}
        </Btn>
      )}
      <Btn
        kind="filled"
        icon={actionIcon || (closeOnly ? "status.check" : "ui.save")}
        loading={actionLoading}
        disabled={actionDisabled}
        type={onSubmit ? "submit" : actionType}
        form={onSubmit ? `${titleId}-form` : undefined}
        onClick={closeOnly ? onClose : onSubmit ? undefined : onAction}
      >
        {closeOnly ? (action === "Save" ? "Done" : action) : action}
      </Btn>
    </footer>
  );

  return createPortal(
    <div
      className="ok-scrim"
      onMouseDown={(e) => {
        if (dismissable && e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        ref={ref}
        className={`ok-popout ${wide ? "wide" : ""} ${className}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header>
          <ChipIcon icon={icon} tone={tone} size="lg" />
          <div className="ttl">
            <h2 className="ok-h2" id={titleId}>{title}</h2>
            {hint && <p className="hint">{hint}</p>}
          </div>
          {head && <span className="head-x">{head}</span>}
          <IconBtn icon="ui.close" label="Close" onClick={onClose} />
        </header>
        <Body className="body scroll-area" {...bodyProps}>
          {children}
        </Body>
        {footer === undefined ? defaultFooter : footer}
      </div>
    </div>,
    document.body,
  );
}
