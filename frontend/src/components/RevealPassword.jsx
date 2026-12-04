import React, { useState, useRef, useEffect } from "react";
import { Eye, ShieldOff, CheckCircle, Copy, Check } from "lucide-react";
import useAccountReveal, { formatRevealTime } from "../lib/useAccountReveal";
import { entryTypeInfo } from "../lib/entryTypes";

// `reveal` (optional): a useAccountReveal() session shared with sibling
// components (e.g. the custom field rows in Vault.jsx) so they all use one
// reveal call. The owner of a shared session attaches its containerRef to
// a wrapper around all of them. Without it, this component runs its own.
// `entryType` (optional): SECURE_NOTE reveals as a multi-line block instead of the one-line pill.
export default function RevealPassword({ accountId, isAdmin, onRequestAccess, onGrantExpired, onRevealed, reveal: sharedReveal, entryType }) {
  const typeInfo = entryTypeInfo(entryType);
  const ownReveal = useAccountReveal(sharedReveal ? null : accountId, { onGrantExpired, onRevealed });
  const reveal = sharedReveal || ownReveal;
  const { data, expired, shown, screenTimeLeft, loading, error, setError } = reveal;
  const password = data?.password ?? null;

  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef(null);
  useEffect(() => () => clearTimeout(copiedTimerRef.current), []);

  const handleCopy = async () => {
    if (!password || password === "USE_GOOGLE_SSO") return;
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      setError("Failed to copy to clipboard");
    }
  };

  const handleReveal = () => {
    if (loading) return;
    reveal.show("password");
  };

  const handleDone = () => reveal.hideAll();

  // Standalone: the pill itself is the click-outside boundary.
  const pillRef = sharedReveal ? undefined : reveal.containerRef;

  // ── EXPIRED: Admin can never be expired from the UI ───────────────────────
  if (expired && !isAdmin) {
    // We render null here because Vault.jsx parent will unmount us immediately
    // when we call onGrantExpired() and it flips hasGrant to false.
    return null;
  }

  // ── REVEALED ──────────────────────────────────────────────────────────────
  if (password && shown.has("password")) {
    if (password === "USE_GOOGLE_SSO") {
      return (
        <div
          ref={pillRef}
          className="ov-secret sso"
        >
          <span className="ov-secret-msg">
            Use the Google account in the email field to login
          </span>
          {screenTimeLeft !== null && screenTimeLeft > 0 && (
            <div className="ov-secret-timer">
              {formatRevealTime(screenTimeLeft)}
            </div>
          )}
          <button
            onClick={handleDone}
            className="ov-secret-done"
            aria-label="Done — dismiss" data-tip="Done — dismiss"
          >
            <CheckCircle className="h-4 w-4" />
          </button>
        </div>
      );
    }

    if (typeInfo.multiline) {
      return (
        <div
          ref={pillRef}
          className="ov-secret ov-secret-block"
          onCopy={(e) => e.preventDefault()}
          onContextMenu={(e) => e.preventDefault()}
          onDragStart={(e) => e.preventDefault()}
        >
          <div className="ov-secret-row">
            <ShieldOff className="ov-secret-ic h-3.5 w-3.5 shrink-0" />
            <span className="ov-secret-lbl grow">{typeInfo.secretLabel}</span>
            <button
              type="button"
              onClick={handleCopy}
              aria-label="Copy note" data-tip="Copy note"
              className="ov-secret-copy"
            >
              {copied ? <Check className="ov-ok-ic h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
            {screenTimeLeft !== null && screenTimeLeft > 0 && (
              <div className="ov-secret-timer">
                {formatRevealTime(screenTimeLeft)}
              </div>
            )}
            <button
              onClick={handleDone}
              className="ov-secret-done"
              aria-label="Done — hide note now" data-tip="Done — hide note now"
            >
              <CheckCircle className="h-4 w-4" />
            </button>
          </div>
          <pre
            className="ov-secret-note"
            style={{ maxHeight: 280, margin: 0, userSelect: "none", WebkitUserSelect: "none", MozUserSelect: "none" }}
          >
            {password}
          </pre>
          {copied && <div className="ov-copied">Copied!</div>}
        </div>
      );
    }

    return (
      <div
        ref={pillRef}
        className="ov-secret"
        onCopy={(e) => e.preventDefault()}
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
      >
        <ShieldOff className="ov-secret-ic h-3.5 w-3.5 shrink-0" />
        <button
          type="button"
          onClick={handleCopy}
          data-tip="Click to copy"
          className="ov-secret-val"
          style={{ userSelect: "none", WebkitUserSelect: "none", MozUserSelect: "none" }}
        >
          {password}
          {copied ? <Check className="ov-ok-ic h-3 w-3" /> : <Copy className="h-3 w-3 opacity-50" />}
        </button>
        {copied && <span className="ov-copied">Copied!</span>}
        {screenTimeLeft !== null && screenTimeLeft > 0 && (
          <div className="ov-secret-timer">
            {formatRevealTime(screenTimeLeft)}
          </div>
        )}
        <button
          onClick={handleDone}
          className="ov-secret-done"
          aria-label="Done — hide password now" data-tip="Done — hide password now"
        >
          <CheckCircle className="h-4 w-4" />
        </button>
      </div>
    );
  }

  // ── IDLE: dots + eye ──────────────────────────────────────────────────────
  return (
    <div className="ov-secret-idle">
      <span className="ov-dots">••••••••</span>
      <button
        onClick={handleReveal}
        disabled={loading}
        className="iconbtn sm"
        aria-label={`View ${typeInfo.secretLabel}`} data-tip={`View ${typeInfo.secretLabel}`}
      >
        <Eye className="h-4 w-4" />
      </button>
      {error && <span className="ov-inline-error">{error}</span>}
    </div>
  );
}
