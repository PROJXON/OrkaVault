import React from "react";
import Icon from "./Icon";
import Btn from "./Btn";

/*
 * Error state (DS states): one line, an icon, and Try again. Never over two
 * lines. Omit `onRetry` when there is nothing to retry.
 */
export default function ErrorState({ text = "Something went wrong.", onRetry, retryLabel = "Try again", busy = false, className = "" }) {
  return (
    <div className={`ok-error ${className}`} role="alert">
      <Icon name="status.broken" size={18} />
      <span className="ok-grow">{text}</span>
      {onRetry && (
        <Btn kind="outlined" size="sm" icon="ui.sync" loading={busy} onClick={onRetry}>
          {retryLabel}
        </Btn>
      )}
    </div>
  );
}
