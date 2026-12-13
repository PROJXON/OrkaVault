import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../lib/api";
import { useAuth } from "../lib/authContext";
import { formatDate, useContent, useContentState } from "../lib/content";
import { legalPath } from "../lib/contentRegistry";
import { InlineLegalLink as LegalLink } from "./LegalLinks";
import ContentMarkdown from "./ContentMarkdown";
import { LegalDraftBanner } from "../pages/legal/LegalLayout";
import { AppMark, Btn, Check, ChipIcon } from "./kit";

// Post-authentication policy gate (NEW-FEAT §3.2, NIST SP 800-53 AC-8 b;
// Phase 4b). ProtectedRoute renders this instead of the app while /auth/me
// reports pendingAcceptances: policies (Terms, Privacy, System Use Notice)
// the user has never accepted, or that an admin re-published with "Publish &
// require re-acceptance". It runs before the MFA setup redirect, so a new
// user sees it first. The only ways out are accepting or signing out.
//
// One card per pending policy, one checkbox each; "Accept and continue"
// sends them all in one /auth/acknowledge call. The server enforces the same
// gate (requireAuth), so this is UX only.

function PolicyCard({ pending, checked, onChange, disabled }) {
  const item = useContent(pending.key);
  const title = pending.title || item?.title || pending.key;
  const isNotice = pending.key === "NOTICE";
  const path = legalPath(pending.key);
  const heading = pending.firstTime ? title : `Our ${title} has changed`;
  const showChangeNote = !pending.firstTime && pending.changeNote;

  return (
    <section aria-labelledby={`pending-${pending.key}`} className="ov-gate-policy">
      <header className="ok-head">
        <ChipIcon icon="object.policy" tone={pending.firstTime ? "brand" : "warning"} />
        <h2 id={`pending-${pending.key}`} className="ok-h3">
          {heading}
        </h2>
        {!pending.firstTime && <span className="tools ov-sub">Updated {formatDate(pending.publishedAt)}</span>}
      </header>
      {item?.draftBanner && <LegalDraftBanner />}

      {showChangeNote && (
        <p className="ov-gate-change">
          <strong>What changed:</strong> {pending.changeNote}
        </p>
      )}

      {/* AC-8: the full notice text has to be on screen, not behind a link. */}
      {isNotice ? (
        <div className="legal-prose ov-gate-prose">
          {item ? <ContentMarkdown newTabLinks>{item.body}</ContentMarkdown> : <p>Loading…</p>}
        </div>
      ) : (
        path && (
          <p className="ov-gate-read">
            <LegalLink to={path}>{pending.firstTime ? `Read the ${title}` : "Read the updated policy"}</LegalLink>
          </p>
        )
      )}

      <Check
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        label={isNotice ? `I acknowledge the ${title}.` : `I have read and accept the ${title}.`}
      />
    </section>
  );
}

export default function SystemUseNotice({ pending }) {
  const { refreshUser, logout, signedOutPath } = useAuth();
  const { refreshContent } = useContentState();
  const intro = useContent("POLICY_UPDATED_BANNER");
  const navigate = useNavigate();
  const [checked, setChecked] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  // /content/current may be served from the 60s HTTP cache; make sure the
  // text shown is the version being accepted.
  useEffect(() => {
    refreshContent();
  }, [refreshContent]);

  const allChecked = pending.every((p) => checked[p.key]);

  const handleAccept = async () => {
    setError("");
    setSubmitting(true);
    try {
      await api.post("/auth/acknowledge", {
        acceptances: pending.map((p) => ({ key: p.key, version: p.currentVersion })),
      });
      await refreshUser();
    } catch (err) {
      // An admin published again while this screen was open: reload the
      // text and the pending list, and ask again.
      if (err.response?.data?.currentVersions || err.response?.data?.missing) {
        await Promise.all([refreshContent(), refreshUser().catch(() => {})]);
        setChecked({});
        setError("A policy was updated while this page was open. Review the latest version below.");
      } else {
        setError(err.response?.data?.error || "Could not record your acceptance. Try again.");
      }
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await logout();
      navigate(signedOutPath, { replace: true });
    } catch (err) {
      if (err.response?.data?.code === "orkaauth_signout_incomplete") {
        navigate(signedOutPath, { replace: true });
        return;
      }
      setError("Couldn't sign you out. Check your connection and try again.");
    }
  };

  // A full-page card, not a Popout: there is no X, Escape or scrim way out
  // of this gate, only Accept or Sign out (R14: gate behaviour unchanged).
  return (
    <div className="ov-canvas ov-auth consent-safe">
      <div role="dialog" aria-modal="true" aria-labelledby="policy-gate-title" className="ov-auth-card wide">
        <header className="ov-auth-head row">
          <AppMark size="lg" label="" />
          <h1 id="policy-gate-title" className="ok-h2">
            {pending.length === 1 && pending[0].key === "NOTICE" && pending[0].firstTime ? "System Use Notice" : "Policy review"}
          </h1>
        </header>

        {intro && (
          <p className="ov-gate-intro">
            <ContentMarkdown variant="inline">{intro.body}</ContentMarkdown>
          </p>
        )}

        <div className="ov-form-stack">
          {pending.map((p) => (
            <PolicyCard
              key={`${p.key}@${p.currentVersion}`}
              pending={p}
              checked={!!checked[p.key]}
              onChange={(value) => setChecked((c) => ({ ...c, [p.key]: value }))}
              disabled={submitting}
            />
          ))}
        </div>

        {error && (
          <div className="ov-mpage-error" role="alert">
            <span>{error}</span>
          </div>
        )}

        <footer className="ov-gate-foot">
          <Btn kind="text" icon="ui.sign-out" onClick={handleSignOut} disabled={submitting}>
            Sign out
          </Btn>
          <Btn kind="filled" icon="status.check" onClick={handleAccept} loading={submitting} disabled={!allChecked}>
            Accept and continue
          </Btn>
        </footer>
      </div>
    </div>
  );
}
