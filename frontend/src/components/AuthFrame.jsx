import React from "react";
import LegalLinks from "./LegalLinks";
import { AppMark, Field, IconBtn } from "./kit";

/*
 * Frame for the pages outside the shell that sign people in (Login,
 * Register; Phase 11): the DS grid canvas, the OrkaOS mark + "OrkaVault" wordmark, one centered
 * raised card, and the legal links under it. `consent-safe` keeps the card
 * clear of the cookie bar.
 */
export default function AuthFrame({ title, wide = false, children }) {
  return (
    <div className="ov-canvas ov-auth consent-safe">
      <main className={`ov-auth-card ${wide ? "wide" : ""}`}>
        <header className="ov-auth-head">
          {/* Same brand as the sidebar: OrkaOS orca mark + "OrkaVault" in bold. */}
          <div className="brand-mark ov-auth-brand">
            <AppMark app="orca" size="brand" label="" />
            <span className="brand-name">
              <span className="lead">Orka</span>
              <span className="nm2">Vault</span>
            </span>
          </div>
          <h1 className="ok-h2">{title}</h1>
        </header>
        {children}
      </main>
      <LegalLinks className="ov-auth-legal" />
    </div>
  );
}

/* A password Field with a show/hide icon button inside the input. */
export function PasswordField({ shown, onToggle, inputClassName = "", required = true, ...rest }) {
  return (
    <div className="ov-pw">
      <Field type={shown ? "text" : "password"} required={required} inputClassName={`ov-pw-input ${inputClassName}`} {...rest} />
      <IconBtn
        icon={shown ? "ui.hide" : "ui.view"}
        size="sm"
        label={shown ? "Hide password" : "Show password"}
        className="ov-pw-toggle"
        onClick={onToggle}
      />
    </div>
  );
}
