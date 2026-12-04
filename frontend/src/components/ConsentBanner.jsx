import React, { useEffect, useRef, useState } from "react";
import {
  setConsent,
  closeConsentSettings,
  isDesktopApp,
  useConsent,
  useConsentSettingsRequested,
} from "../lib/consent";
import LegalLinks from "./LegalLinks";
import ContentMarkdown from "./ContentMarkdown";
import { useContent } from "../lib/content";
import { Btn, Check } from "./kit";

// Non-modal bottom bar (NEW-FEAT §2.3): the page behind it stays readable
// and usable, so legal pages can be read before choosing. Shown until a
// choice for the current consent version (the required COOKIES version,
// see consent.js) exists, or when re-opened via openConsentSettings().
// Skipped in the desktop app, where clicking "Continue with Google" is the
// consent action (see GoogleAuthGate). The explanatory text is the
// CONSENT_BANNER content item; the buttons and category labels are UI.
export default function ConsentBanner() {
  const text = useContent("CONSENT_BANNER");
  const consent = useConsent();
  const settingsRequested = useConsentSettingsRequested();
  const [managing, setManaging] = useState(false);
  const [thirdPartyAuth, setThirdPartyAuth] = useState(consent?.thirdPartyAuth ?? false);
  const regionRef = useRef(null);

  const visible = !isDesktopApp() && (consent === null || settingsRequested);

  useEffect(() => {
    if (!visible) return;
    if (settingsRequested) {
      setManaging(true);
      setThirdPartyAuth(consent?.thirdPartyAuth ?? false);
    }
    regionRef.current?.focus();
  }, [visible, settingsRequested]); // eslint-disable-line react-hooks/exhaustive-deps

  // Publish the bar's height as --consent-banner-h so pages using the
  // .consent-safe class (sign-in, registration, legal pages) can pad their
  // bottom and nothing ends up hidden behind the bar.
  useEffect(() => {
    const el = regionRef.current;
    if (!visible || !el) return;
    const root = document.documentElement;
    const update = () => root.style.setProperty("--consent-banner-h", `${el.offsetHeight}px`);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--consent-banner-h");
    };
  }, [visible]);

  if (!visible) return null;

  const choose = (value) => {
    setConsent({ thirdPartyAuth: value });
    setManaging(false);
  };

  return (
    <div
      ref={regionRef}
      tabIndex={-1}
      role="region"
      aria-label="Cookie and storage preferences"
      className="no-print ov-consent"
    >
      <div className="ov-consent-in">
        {text && (
          <div className="ov-consent-text">
            <ContentMarkdown variant="inline">{text.body}</ContentMarkdown>
          </div>
        )}

        {managing && (
          <div className="ov-consent-cats">
            <Check
              checked
              disabled
              label={
                <span>
                  <strong>Strictly necessary</strong>
                  <span className="ov-cell-sub">Sign-in session, security token, theme, and remembered-device keys. Always on.</span>
                </span>
              }
            />
            <Check
              checked={thirdPartyAuth}
              onChange={setThirdPartyAuth}
              label={
                <span>
                  <strong>Sign in with Google</strong>
                  <span className="ov-cell-sub">Loads Google Identity Services on the sign-in and registration pages only.</span>
                </span>
              }
            />
          </div>
        )}

        <div className="ov-consent-actions">
          <LegalLinks showCookieSettings={false} className="ov-grow-left" />
          {managing ? (
            <>
              {settingsRequested && consent !== null && (
                <Btn kind="text" size="sm" onClick={() => { setManaging(false); closeConsentSettings(); }}>
                  Cancel
                </Btn>
              )}
              <Btn kind="filled" size="sm" onClick={() => choose(thirdPartyAuth)}>
                Save choices
              </Btn>
            </>
          ) : (
            <>
              <Btn kind="text" size="sm" icon="ui.sliders" onClick={() => setManaging(true)}>
                Manage
              </Btn>
              {/* Reject is styled the same as Accept: no nudging toward consent. */}
              <Btn kind="tonal" size="sm" onClick={() => choose(false)}>
                Reject optional
              </Btn>
              <Btn kind="tonal" size="sm" onClick={() => choose(true)}>
                Accept
              </Btn>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
