import React, { useState, useEffect, useCallback } from "react";
import { format } from "date-fns";
import api, { API_BASE_URL } from "../../lib/api";
import { useAuth } from "../../lib/authContext";
import { Btn, Check, Confirm, Empty, ErrorState, Field, Head, Icon, IconBtn, Popout, Skeleton, Table, Tag } from "../kit";

// Settings → Integrations (Phase 4c §4b; restyled on the kit in Phase 10,
// behaviour unchanged, R14). ADMIN only; the server enforces it on every
// /api/api-keys route, the Settings route guard is UX only.
//
// The plaintext key exists only in KeyDialog's local state, for as long as
// the reveal step is open. It's never put in parent/global state, storage,
// the URL or the console, and it's cleared on close and unmount. While it's
// shown, Escape, the scrim and the X can't close the dialog: only Done,
// after "I've stored this key".

const EXPIRY_OPTIONS = [
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "365", label: "365 days" },
  { value: "never", label: "Never" },
];
const ENDPOINT = `${API_BASE_URL}/external/v1/audit`;

const fmt = (d) => (d ? format(new Date(d), "MMM d, yyyy") : "–");
const fmtTime = (d) => (d ? format(new Date(d), "MMM d, yyyy, h:mm a") : "Never");

function errorText(e) {
  if (e.response?.status === 429) return e.response.data?.error || "Too many attempts. Wait a few minutes and try again.";
  return e.response?.data?.error || "Something went wrong. Try again.";
}

function CopyButton({ text, label = "Copy" }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <Btn kind="outlined" icon={copied ? "status.check" : "ui.copy"} onClick={copy}>
      {copied ? "Copied" : label}
    </Btn>
  );
}

/** Create (no `target`) or regenerate (`target` = the key being replaced). */
function KeyDialog({ target, onClose }) {
  const isRegen = !!target;
  const [name, setName] = useState("");
  const [expiry, setExpiry] = useState("90");
  const [keepPeriod, setKeepPeriod] = useState(true);
  const [mfaCode, setMfaCode] = useState("");
  // OrkaAuth (Phase 11c): no code field. The server wants a TOTP check at
  // OrkaAuth within 5 minutes, else 403 step_up and lib/api.js sends the
  // browser to the portal for one (the user then repeats the action).
  const { orkaAuth } = useAuth();
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [key, setKey] = useState(null); // plaintext, reveal step only
  const [stored, setStored] = useState(false);

  // Clear the plaintext if the dialog is unmounted any other way.
  useEffect(() => () => setKey(null), []);

  // While the key is shown, Esc must not close the dialog. (Window capture
  // runs before the kit overlay's document listener.)
  useEffect(() => {
    if (!key) return undefined;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [key]);

  const submit = async () => {
    setError("");
    setSubmitting(true);
    const expiresInDays = expiry === "never" ? null : Number(expiry);
    const code = orkaAuth ? {} : { mfaCode };
    try {
      const { data } = isRegen
        ? await api.post(`/api-keys/${target.id}/regenerate`, {
            ...code,
            ...(!keepPeriod && { expiresInDays }),
          })
        : await api.post("/api-keys", { name, expiresInDays, ...code });
      setKey(data.key);
    } catch (err) {
      setError(errorText(err));
      setMfaCode(""); // keep the rest of the form
    } finally {
      setSubmitting(false);
    }
  };

  const done = () => {
    setKey(null);
    onClose(true);
  };

  if (key) {
    return (
      <Popout
        open
        onClose={() => {}}
        dismissable={false}
        className="ov-nox"
        icon="ui.key"
        tone="warning"
        title="Copy your API key"
        footer={
          <footer>
            <Btn kind="filled" icon="status.check" disabled={!stored} onClick={done}>
              Done
            </Btn>
          </footer>
        }
      >
        <div className="ov-form-stack">
          <div className="ok-row-flex">
            <Field className="ok-grow" readOnly value={key} aria-label="API key" inputClassName="ov-mono" onFocus={(e) => e.target.select()} />
            <CopyButton text={key} />
          </div>
          <div className="ov-note" style={{ "--tone": "var(--error-text)" }}>
            <span className="ov-note-h">
              <Icon name="status.attention" size={16} />
              Shown only once
            </span>
            <span>Store it in OrkaSecurity's secret settings now. If you lose it, regenerate a new one.</span>
          </div>
          <Check label="I've stored this key" checked={stored} onChange={setStored} />
        </div>
      </Popout>
    );
  }

  return (
    <Popout
      open
      onClose={() => onClose(false)}
      icon="ui.key"
      tone="brand"
      title={isRegen ? `Regenerate "${target.name}"` : "Generate API key"}
      action={isRegen ? "Regenerate" : "Generate"}
      actionIcon={isRegen ? "ui.sync" : "ui.key"}
      actionLoading={submitting}
      actionDisabled={(!orkaAuth && mfaCode.length !== 6) || (!isRegen && !name.trim())}
      onSubmit={submit}
      foot={error ? <span className="ov-inline-error" role="alert">{error}</span> : null}
    >
      <div className="ov-form-stack">
        {isRegen ? (
          <div className="ov-note" style={{ "--tone": "var(--warning-text)" }}>
            <span className="ov-note-h">
              <Icon name="status.attention" size={16} />
              The current key (…{target.last4}) stops working at once
            </span>
            <span>
              OrkaSecurity fails until you paste in the new one. For zero downtime, generate a second key, switch OrkaSecurity
              to it, then revoke this one.
            </span>
          </div>
        ) : (
          <Field
            label="Name"
            icon="field.f-text"
            required
            maxLength={64}
            placeholder="e.g. OrkaSecurity production"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        )}

        {isRegen && <Check label="Keep the current key's expiry period" checked={keepPeriod} onChange={setKeepPeriod} />}
        {(!isRegen || !keepPeriod) && (
          <Field
            label="Expires"
            type="select"
            icon="ui.calendar"
            options={EXPIRY_OPTIONS}
            value={expiry}
            onChange={(e) => setExpiry(e.target.value)}
            hint={expiry === "never" ? "A key that never expires stays valid until someone revokes it. Prefer an expiry and rotate." : undefined}
          />
        )}

        {orkaAuth ? (
          <p className="ov-muted-note">
            A long-lived credential needs a recent authenticator check. If you haven't entered a code in OrkaAuth in the
            last 5 minutes, you'll be taken there for one, then back here to {isRegen ? "regenerate" : "generate"} again.
          </p>
        ) : (
          <Field
            label="Authenticator code"
            icon="ui.lock"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            pattern="\d{6}"
            maxLength={6}
            placeholder="6-digit code"
            inputClassName="ov-mono ov-otp-input"
            hint="Required to create a long-lived credential."
            value={mfaCode}
            onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ""))}
          />
        )}
      </div>
    </Popout>
  );
}

function RevokeDialog({ target, onClose }) {
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const revoke = async () => {
    setWorking(true);
    setError("");
    try {
      await api.delete(`/api-keys/${target.id}`);
      onClose(true);
    } catch (e) {
      setError(errorText(e));
      setWorking(false);
    }
  };
  return (
    <Confirm
      open
      verb="Revoke"
      object={target.name}
      text={`OrkaSecurity stops receiving audit logs at once if it uses this key (…${target.last4}).`}
      keepLabel="Cancel"
      busy={working}
      onCancel={() => onClose(false)}
      onConfirm={revoke}
    >
      {error && (
        <p className="ov-inline-error" role="alert">
          {error}
        </p>
      )}
    </Confirm>
  );
}

const STATUS_TONE = { ACTIVE: "success", EXPIRED: "neutral", REVOKED: "error" };

export default function IntegrationsTab() {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [dialog, setDialog] = useState(null); // { type: "create" | "regenerate" | "revoke", target? }

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/api-keys${showHistory ? "?include=all" : ""}`);
      setData(data);
      setLoadError("");
    } catch (e) {
      setLoadError(errorText(e));
    }
  }, [showHistory]);

  useEffect(() => {
    load();
  }, [load]);

  const closeDialog = useCallback(
    (changed) => {
      setDialog(null);
      if (changed) load();
    },
    [load],
  );

  const keys = data?.keys ?? [];
  const visible = showHistory ? keys : keys.filter((k) => k.status === "ACTIVE");
  const atLimit = data && data.activeCount >= data.maxActive;

  const cols = [
    { key: "name", label: "Name", render: (k) => <span className="ov-cell-main">{k.name}</span> },
    { key: "last4", label: "Key", sortable: false, render: (k) => <span className="ov-mono">oksec_…{k.last4}</span> },
    {
      key: "createdAt",
      label: "Created",
      sortValue: (k) => new Date(k.createdAt).getTime(),
      render: (k) => (
        <span>
          {fmt(k.createdAt)}
          {k.createdBy && (
            <span className="ov-cell-sub">
              by {k.createdBy.name}
              {!k.createdBy.active && " (deactivated)"}
            </span>
          )}
        </span>
      ),
    },
    {
      key: "expiresAt",
      label: "Expires",
      sortValue: (k) => (k.expiresAt ? new Date(k.expiresAt).getTime() : null),
      render: (k) => (k.expiresAt ? fmt(k.expiresAt) : "Never"),
    },
    {
      key: "lastUsedAt",
      label: "Last used",
      sortValue: (k) => (k.lastUsedAt ? new Date(k.lastUsedAt).getTime() : null),
      render: (k) => fmtTime(k.lastUsedAt),
    },
    {
      key: "status",
      label: "Status",
      render: (k) => (
        <span>
          <Tag tone={STATUS_TONE[k.status] || "neutral"}>{k.status.charAt(0) + k.status.slice(1).toLowerCase()}</Tag>
          {k.status === "REVOKED" && k.revokedBy && <span className="ov-cell-sub">by {k.revokedBy.name}</span>}
        </span>
      ),
    },
    {
      key: "actions",
      label: <span className="ok-sr">Actions</span>,
      sortable: false,
      num: true,
      render: (k) =>
        k.status === "ACTIVE" ? (
          <span className="ov-row-actions">
            <IconBtn icon="ui.sync" size="sm" label={`Regenerate ${k.name}`} tip="Regenerate" onClick={() => setDialog({ type: "regenerate", target: k })} />
            <IconBtn icon="ui.trash" size="sm" label={`Revoke ${k.name}`} tip="Revoke" onClick={() => setDialog({ type: "revoke", target: k })} />
          </span>
        ) : null,
    },
  ];

  return (
    <section className="ok-card">
      <Head
        icon="object.connector"
        tone="brand"
        title="OrkaSecurity API keys"
        tools={
          <>
            {data && (
              <span className="ov-sub ok-num">
                {atLimit
                  ? `Maximum of ${data.maxActive} active keys. Revoke one to create another.`
                  : `${data.activeCount} of ${data.maxActive} active`}
              </span>
            )}
            <Btn kind="filled" size="sm" icon="ui.key" onClick={() => setDialog({ type: "create" })} disabled={!data || atLimit}>
              Generate key
            </Btn>
          </>
        }
      />

      <div className="ov-form-stack">
        <div className="ok-row-flex">
          <Field
            className="ok-grow"
            readOnly
            value={ENDPOINT}
            aria-label="Endpoint"
            inputClassName="ov-mono"
            hint="Read-only: the key can only read the audit log. Send it only in the Authorization: Bearer header."
          />
          <CopyButton text={ENDPOINT} />
        </div>

        {data && !data.externalApiEnabled && (
          <div className="ov-note" style={{ "--tone": "var(--warning-text)" }}>
            <span className="ov-note-h">
              <Icon name="status.attention" size={16} />
              The external audit API is off on the server
            </span>
            <span>Every key is rejected right now (kill switch). Keys can still be managed here. See DEVHELP.md to enable it.</span>
          </div>
        )}
        {loadError && (
          <div className="ov-mpage-error" role="alert">
            <span>{loadError}</span>
          </div>
        )}

        {!data ? (
          loadError ? (
            <ErrorState text="Couldn't load the API keys." onRetry={load} />
          ) : (
            <Skeleton kind="row" n={3} />
          )
        ) : (
          <Table
            caption="API keys"
            cols={cols}
            rows={visible}
            n={25}
            empty={<Empty icon="ui.key" text={`No ${showHistory ? "" : "active "}keys.`} />}
          />
        )}

        <Check label="Show revoked and expired keys" checked={showHistory} onChange={setShowHistory} />
      </div>

      {dialog?.type === "create" && <KeyDialog onClose={closeDialog} />}
      {dialog?.type === "regenerate" && <KeyDialog target={dialog.target} onClose={closeDialog} />}
      {dialog?.type === "revoke" && <RevokeDialog target={dialog.target} onClose={closeDialog} />}
    </section>
  );
}
