import React, { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import api from "../lib/api";
import { useAuth } from "../lib/authContext";
import ContentTab from "../components/ContentAdmin";
import IntegrationsTab from "../components/settings/IntegrationsTab";
import {
  Btn,
  ChipIcon,
  Confirm,
  Empty,
  ErrorState,
  Field,
  Head,
  IconBtn,
  Skeleton,
  TabPanel,
  Tabs,
  Toggle,
  usePop,
} from "../components/kit";

/*
 * Settings (Phase 10, ADMIN). Tabs with icons; every form is kit Fields in a
 * card with its save button bottom right. The saves are the same
 * POST /policies/bulk calls with the same names and types. "Saved" and
 * failures are pop badges; a failure also shows in place. Content and
 * Integrations are their own components (ContentAdmin.jsx,
 * settings/IntegrationsTab.jsx); their publish / show-once key / TOTP
 * step-up behaviour is unchanged (R14).
 */

function InlineError({ text, onDismiss }) {
  if (!text) return null;
  return (
    <div className="ov-mpage-error" role="alert">
      <span>{text}</span>
      {onDismiss && <IconBtn icon="ui.close" size="sm" label="Dismiss" onClick={onDismiss} />}
    </div>
  );
}

/* Reads the named policies into `defaults`' shape (keeps defaults for unset ones). */
function usePolicies(defaults) {
  const [values, setValues] = useState(defaults);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const load = async () => {
    setLoadError(false);
    try {
      const { data } = await api.get("/policies");
      const next = { ...defaults };
      data.forEach((p) => {
        if (p.name in next && p.value !== null && p.value !== undefined) next[p.name] = p.value;
      });
      setValues(next);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { values, setValues, loading, loadError, reload: load };
}

function useSave(build) {
  const pop = usePop();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    setSaving(true);
    setError("");
    try {
      await api.post("/policies/bulk", { policies: build() });
      pop("Saved");
    } catch {
      setError("Failed to save settings.");
      pop("Couldn't save", { kind: "failed" });
    } finally {
      setSaving(false);
    }
  };
  return { saving, error, setError, save };
}

/* ── Policies ─────────────────────────────────────────────────────────── */

function PoliciesTab() {
  const { values: s, setValues: set, loading, loadError, reload } = usePolicies({
    MIN_HEALTH_SCORE: "40",
    ROTATION_WARNING_DAYS: "7",
    OFFBOARDING_ALERT_DAYS: "30",
    REQUIRE_TOTP_QR: "true",
  });
  const { saving, error, setError, save } = useSave(() => [
    { name: "MIN_HEALTH_SCORE", value: s.MIN_HEALTH_SCORE, type: "SYSTEM" },
    { name: "ROTATION_WARNING_DAYS", value: s.ROTATION_WARNING_DAYS, type: "SYSTEM" },
    { name: "OFFBOARDING_ALERT_DAYS", value: s.OFFBOARDING_ALERT_DAYS, type: "SYSTEM" },
    { name: "REQUIRE_TOTP_QR", value: s.REQUIRE_TOTP_QR, type: "SECURITY" },
  ]);

  return (
    <section className="ok-card">
      <Head icon="object.policy" tone="brand" title="Security policies" />
      {loading ? (
        <Skeleton kind="row" n={4} />
      ) : loadError ? (
        <ErrorState text="Couldn't load the policies." onRetry={reload} />
      ) : (
        <>
          <div className="ov-form-grid">
            <Field
              label="Minimum password health score"
              type="number"
              icon="field.f-number"
              hint="Below this, the owner and admins get an alert."
              value={s.MIN_HEALTH_SCORE}
              onChange={(e) => set({ ...s, MIN_HEALTH_SCORE: e.target.value })}
            />
            <Field
              label="Rotation warning (days before due)"
              type="number"
              icon="ui.sync"
              value={s.ROTATION_WARNING_DAYS}
              onChange={(e) => set({ ...s, ROTATION_WARNING_DAYS: e.target.value })}
            />
            <Field
              label="Offboarding alert (days before end date)"
              type="number"
              icon="ui.logout"
              value={s.OFFBOARDING_ALERT_DAYS}
              onChange={(e) => set({ ...s, OFFBOARDING_ALERT_DAYS: e.target.value })}
            />
            <div className="ok-field">
              <label>Require an authenticator QR for Google Workspace entries</label>
              <Toggle
                label="Required"
                showLabel
                on={s.REQUIRE_TOTP_QR !== "false"}
                onChange={(on) => set({ ...s, REQUIRE_TOTP_QR: on ? "true" : "false" })}
              />
              <span className="ok-hint">CSV import always skips it and flags the entries for a QR upload.</span>
            </div>
          </div>
          <InlineError text={error} onDismiss={() => setError("")} />
          <div className="ov-form-actions">
            <Btn kind="filled" icon="ui.save" loading={saving} onClick={save}>
              Save policies
            </Btn>
          </div>
        </>
      )}
    </section>
  );
}

/* ── Require new MFA (incident response) ──────────────────────────────── */

// Typed word that unlocks the danger button: this signs out every user.
const MFA_RESET_WORD = "RESET";

function MfaResetCard() {
  const pop = usePop();
  const { logout } = useAuth();
  const [status, setStatus] = useState(null);
  const [statusError, setStatusError] = useState(false);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dialogError, setDialogError] = useState("");

  const loadStatus = async () => {
    setStatusError(false);
    try {
      const { data } = await api.get("/users/mfa/reset-status");
      setStatus(data);
    } catch {
      setStatusError(true);
    }
  };
  useEffect(() => {
    loadStatus();
  }, []);

  const close = () => {
    setOpen(false);
    setTyped("");
    setMfaCode("");
    setDialogError("");
  };

  const run = async () => {
    setBusy(true);
    setError("");
    setDialogError("");
    try {
      const { data } = await api.post("/users/mfa/force-reset", {
        mfaCode,
        reason: reason.trim() || undefined,
      });
      close();
      pop(`${data.usersFlagged} ${data.usersFlagged === 1 ? "user" : "users"} must set up a new authenticator`);
      // This admin was signed out with everyone else; go to sign-in now
      // rather than on the next failed request.
      // The server already ended every session (tokensValidAfter), so a
      // failed cookie delete here can't keep anyone in.
      await logout().catch(() => {});
    } catch (e) {
      const msg = e.response?.data?.error || "Failed to require new MFA.";
      if (e.response?.data?.code === "STEP_UP_FAILED" || e.response?.status === 429) {
        // Wrong / reused code or lockout: keep the dialog open to retry.
        setDialogError(msg);
        setMfaCode("");
      } else {
        setError(msg);
        pop("Couldn't require new MFA", { kind: "failed" });
        close();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="ok-card">
      <Head
        icon="progress.shield"
        tone="warning"
        title="Require new MFA for everyone"
        tools={
          status && status.pending > 0 ? (
            <span className="ov-sub ok-num">
              {status.pending} of {status.total} still to renew
            </span>
          ) : null
        }
      />
      <div className="ov-form-stack">
        <p className="ov-muted-note">
          Use this if authenticator secrets may have leaked (for example, a vulnerable package or a third-party
          service saw them). Every user is signed out and every remembered device is removed. Users sign in with
          their current code once, then can do nothing until they scan a new QR code. You're included. Keep the
          old OrkaVault entry in your authenticator app until the new QR code is on screen: you need its code to
          sign in.
        </p>
        {statusError && <ErrorState text="Couldn't load how many users still have to renew." onRetry={loadStatus} />}
        <Field
          label="Reason (optional, audit log only)"
          icon="object.doc"
          placeholder="e.g. TOTP secrets exposed to an external QR service"
          maxLength={300}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <InlineError text={error} onDismiss={() => setError("")} />
        <div className="ov-form-actions">
          <Btn kind="danger" icon="ui.lock" onClick={() => setOpen(true)}>
            Require new MFA
          </Btn>
        </div>
      </div>

      <Confirm
        open={open}
        verb="Require new MFA for"
        action="Require new MFA"
        object="every user"
        icon="ui.lock"
        keepLabel="Cancel"
        text={`Everyone, you included, is signed out now. Sign back in with your current authenticator code (keep the old entry in your app), then set up the new one. Type ${MFA_RESET_WORD} and a code from your authenticator app to confirm.`}
        busy={busy}
        actionDisabled={typed !== MFA_RESET_WORD || !/^\d{6}$/.test(mfaCode)}
        onCancel={close}
        onConfirm={run}
      >
        <div className="ov-form-stack">
          <Field
            label={`Type ${MFA_RESET_WORD}`}
            placeholder={MFA_RESET_WORD}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
          />
          <Field
            label="Authenticator code"
            placeholder="123456"
            inputMode="numeric"
            maxLength={6}
            autoComplete="one-time-code"
            value={mfaCode}
            onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ""))}
          />
          <InlineError text={dialogError} />
        </div>
      </Confirm>
    </section>
  );
}

/* ── Sign-in blocks (IP blocks + account MFA lockouts) ────────────────── */

const fmtWhen = (d) => new Date(d).toLocaleString();

function SignInBlocksCard() {
  const pop = usePop();
  const [rows, setRows] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [clearing, setClearing] = useState(null);

  const load = async () => {
    setLoadError(false);
    try {
      const { data } = await api.get("/auth-blocks");
      setRows(data);
    } catch {
      setLoadError(true);
    }
  };
  useEffect(() => {
    load();
  }, []);

  const lift = async (r) => {
    setClearing(`${r.scope}:${r.key}`);
    try {
      await api.delete(`/auth-blocks/${r.scope}/${encodeURIComponent(r.key)}`);
      pop(r.blocked ? "Block lifted" : "Cleared");
      await load();
    } catch {
      pop("Couldn't lift the block", { kind: "failed" });
    } finally {
      setClearing(null);
    }
  };

  const blockedCount = rows?.filter((r) => r.blocked).length ?? 0;

  return (
    <section className="ok-card">
      <Head
        icon="ui.lock"
        tone={blockedCount ? "error" : "neutral"}
        title="Sign-in blocks"
        tools={
          <span className="ov-sub ok-num">
            {blockedCount} blocked
          </span>
        }
      />
      <p className="ov-muted-note">
        10 failed sign-in or MFA attempts in 15 minutes from one IP block it from signing in for 10 minutes, then 30
        minutes, 1 hour and 24 hours on repeat. 10 wrong MFA codes for one account lock its code checks for 15
        minutes. Shown: active blocks and anything with failures in the last 24 hours. Every block is in the audit
        log with its IP.
      </p>
      {loadError ? (
        <ErrorState text="Couldn't load the sign-in blocks." onRetry={load} />
      ) : rows === null ? (
        <Skeleton kind="row" n={3} />
      ) : rows.length === 0 ? (
        <Empty icon="progress.shield" text="No failed attempts in the last 24 hours." />
      ) : (
        rows.map((r) => (
          <div key={`${r.scope}:${r.key}`} className="ok-mini ov-wa-item">
            <ChipIcon icon={r.scope === "IP" ? "ui.place" : "ui.profile"} tone={r.blocked ? "error" : "neutral"} />
            <span className="ok-grow ov-mini-txt">
              <span className="ov-mono ok-ell">
                {r.label}
                {r.name ? ` (${r.name})` : ""}
              </span>
              <span className="ov-sub">
                {r.scope === "IP" ? "IP address" : "Account MFA codes"}
                {r.blocked
                  ? ` · blocked until ${fmtWhen(r.lockedUntil)}`
                  : ` · ${r.failures} failed in the current window`}
                {r.scope === "IP" && r.strikes > 0 ? ` · block #${r.strikes}` : ""}
                {` · last ${fmtWhen(r.lastFailureAt)}`}
                {r.lastReason ? ` (${r.lastReason})` : ""}
              </span>
            </span>
            <span className="end">
              <IconBtn
                icon="ui.unlock"
                size="sm"
                label={r.blocked ? `Lift block on ${r.label}` : `Clear failures for ${r.label}`}
                tip={r.blocked ? "Lift block" : "Clear"}
                disabled={clearing === `${r.scope}:${r.key}`}
                onClick={() => lift(r)}
              />
            </span>
          </div>
        ))
      )}
    </section>
  );
}

/* ── Alerts ───────────────────────────────────────────────────────────── */

function AlertsTab() {
  const { values: u, setValues: set, loading, loadError, reload } = usePolicies({
    DISCORD_WEBHOOK_URL: "",
    GCHAT_WEBHOOK_URL: "",
    WORKSPACE_ALLOWED_IPS: "",
    WORKSPACE_ALLOWED_COUNTRIES: "",
  });
  const { saving, error, setError, save } = useSave(() => [
    { name: "DISCORD_WEBHOOK_URL", value: u.DISCORD_WEBHOOK_URL, type: "ALERTS" },
    { name: "GCHAT_WEBHOOK_URL", value: u.GCHAT_WEBHOOK_URL, type: "ALERTS" },
    { name: "WORKSPACE_ALLOWED_IPS", value: u.WORKSPACE_ALLOWED_IPS, type: "ALERTS" },
    { name: "WORKSPACE_ALLOWED_COUNTRIES", value: u.WORKSPACE_ALLOWED_COUNTRIES, type: "ALERTS" },
  ]);

  return (
    <section className="ok-card">
      <Head icon="ui.bell-ring" tone="warning" title="Chat alerts" />
      {loading ? (
        <Skeleton kind="row" n={4} />
      ) : loadError ? (
        <ErrorState text="Couldn't load the alert settings." onRetry={reload} />
      ) : (
        <>
          <div className="ov-form-stack">
            <Field
              label="Discord webhook URL"
              icon="ui.link"
              placeholder="https://discord.com/api/webhooks/..."
              hint="Access requests (new, approved, denied) post here. Blank turns it off."
              value={u.DISCORD_WEBHOOK_URL}
              onChange={(e) => set({ ...u, DISCORD_WEBHOOK_URL: e.target.value })}
            />
            <Field
              label="Google Chat webhook URL"
              icon="ui.link"
              placeholder="https://chat.googleapis.com/v1/spaces/..."
              hint="The same events, to a Chat space. Blank turns it off."
              value={u.GCHAT_WEBHOOK_URL}
              onChange={(e) => set({ ...u, GCHAT_WEBHOOK_URL: e.target.value })}
            />
            <div className="ov-form-grid">
              <Field
                label="Workspace login allow-list: IPs"
                icon="ui.place"
                placeholder="203.0.113.4, 198.51.100.0"
                hint="Comma-separated. Logins from elsewhere raise an alert. Blank turns it off."
                value={u.WORKSPACE_ALLOWED_IPS}
                onChange={(e) => set({ ...u, WORKSPACE_ALLOWED_IPS: e.target.value })}
              />
              <Field
                label="Workspace login allow-list: countries"
                icon="ui.compass"
                placeholder="US, CA"
                hint="ISO codes. Checked only when Google sends a country."
                value={u.WORKSPACE_ALLOWED_COUNTRIES}
                onChange={(e) => set({ ...u, WORKSPACE_ALLOWED_COUNTRIES: e.target.value })}
              />
            </div>
          </div>
          <InlineError text={error} onDismiss={() => setError("")} />
          <div className="ov-form-actions">
            <Btn kind="filled" icon="ui.save" loading={saving} onClick={save}>
              Save alerts
            </Btn>
          </div>
        </>
      )}
    </section>
  );
}

/* ── Backups ──────────────────────────────────────────────────────────── */

const formatBytes = (bytes) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

function BackupsTab() {
  const pop = usePop();
  const { values: s, setValues: set, loading, loadError, reload } = usePolicies({
    AUDIT_LOG_RETENTION_DAYS: "",
    MAX_AUDIT_BACKUPS: "10",
  });
  const { saving, error, setError, save } = useSave(() => [
    { name: "AUDIT_LOG_RETENTION_DAYS", value: s.AUDIT_LOG_RETENTION_DAYS, type: "SYSTEM" },
    { name: "MAX_AUDIT_BACKUPS", value: s.MAX_AUDIT_BACKUPS, type: "SYSTEM" },
  ]);
  const [backups, setBackups] = useState([]);
  const [backupsError, setBackupsError] = useState(false);
  const [running, setRunning] = useState(false);

  const loadBackups = async () => {
    setBackupsError(false);
    try {
      const { data } = await api.get("/backups");
      setBackups(data);
    } catch {
      setBackupsError(true);
    }
  };
  useEffect(() => {
    loadBackups();
  }, []);

  const handleRunNow = async () => {
    setRunning(true);
    setError("");
    try {
      const { data } = await api.post("/backups/run");
      pop(data.message || "Backup sweep done", { kind: "info" });
      await Promise.all([reload(), loadBackups()]);
    } catch (e) {
      setError(e.response?.data?.error || "Failed to run backup sweep.");
      pop("Couldn't run the backup", { kind: "failed" });
    } finally {
      setRunning(false);
    }
  };

  const download = (b) =>
    api
      .get(`/backups/${b.filename}`, { responseType: "blob" })
      .then(({ data }) => {
        const url = window.URL.createObjectURL(data);
        const a = document.createElement("a");
        a.href = url;
        a.download = b.filename;
        a.click();
        window.URL.revokeObjectURL(url);
      })
      .catch(() => pop("Couldn't download", { kind: "failed" }));

  return (
    <>
      <section className="ok-card">
        <Head icon="ui.history" tone="brand" title="Audit log retention" />
        {loading ? (
          <Skeleton kind="row" n={2} />
        ) : loadError ? (
          <ErrorState text="Couldn't load the retention settings." onRetry={reload} />
        ) : (
          <>
            <div className="ov-form-grid">
              <Field
                label="Retention window (days)"
                type="number"
                icon="ui.calendar"
                min="1"
                placeholder="e.g. 365"
                hint="Older entries are backed up to CSV, then removed. Blank keeps everything."
                value={s.AUDIT_LOG_RETENTION_DAYS}
                onChange={(e) => set({ ...s, AUDIT_LOG_RETENTION_DAYS: e.target.value })}
              />
              <Field
                label="Backups kept"
                type="number"
                icon="ui.archive"
                min="1"
                hint="The oldest go after each sweep."
                value={s.MAX_AUDIT_BACKUPS}
                onChange={(e) => set({ ...s, MAX_AUDIT_BACKUPS: e.target.value })}
              />
            </div>
            <InlineError text={error} onDismiss={() => setError("")} />
            <div className="ov-form-actions">
              <Btn kind="outlined" icon="ui.play" loading={running} onClick={handleRunNow}>
                Run backup now
              </Btn>
              <Btn kind="filled" icon="ui.save" loading={saving} onClick={save}>
                Save
              </Btn>
            </div>
          </>
        )}
      </section>

      <section className="ok-card">
        <Head icon="ui.archive" tone="neutral" title="Backups" tools={<span className="ov-sub ok-num">{backups.length}</span>} />
        {backupsError ? (
          <ErrorState text="Couldn't list the backups." onRetry={loadBackups} />
        ) : backups.length === 0 ? (
          <Empty icon="ui.archive" text="No backups yet." />
        ) : (
          backups.map((b) => (
            <div key={b.filename} className="ok-mini ov-wa-item">
              <ChipIcon icon="field.f-file" tone="neutral" />
              <span className="ok-grow ov-mini-txt">
                <span className="ov-mono ok-ell">{b.filename}</span>
                <span className="ov-sub">
                  {new Date(b.createdAt).toLocaleString()} · {formatBytes(b.sizeBytes)}
                </span>
              </span>
              <span className="end">
                <IconBtn icon="ui.download" size="sm" label={`Download ${b.filename}`} tip="Download" onClick={() => download(b)} />
              </span>
            </div>
          ))
        )}
      </section>
    </>
  );
}

/* ── Departments ──────────────────────────────────────────────────────── */

function DepartmentsTab() {
  const pop = usePop();
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [editingName, setEditingName] = useState("");
  const [error, setError] = useState("");
  const [deletingDept, setDeletingDept] = useState(null);
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);

  const fetchDepartments = async () => {
    setLoadError(false);
    try {
      const { data } = await api.get("/departments");
      setDepartments(data);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDepartments();
  }, []);

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setError("");
    try {
      await api.post("/departments", { name: newName.trim() });
      setNewName("");
      await fetchDepartments();
      pop("Department added");
    } catch (err) {
      setError(err.response?.data?.error || "Failed to add department.");
    }
  };

  const handleRename = async (id) => {
    if (!editingName.trim()) return;
    setError("");
    try {
      await api.patch(`/departments/${id}`, { name: editingName.trim() });
      setEditingId(null);
      await fetchDepartments();
      pop("Renamed");
    } catch (err) {
      setError(err.response?.data?.error || "Failed to rename department.");
    }
  };

  const confirmDelete = async () => {
    if (!deletingDept) return;
    if (deletingDept.userCount > 0 && confirmText !== "Yes") return;
    setError("");
    setDeleting(true);
    try {
      await api.delete(`/departments/${deletingDept.id}`);
      setDeletingDept(null);
      setConfirmText("");
      await fetchDepartments();
      pop("Department deleted");
    } catch (err) {
      setDeletingDept(null);
      setError(err.response?.data?.error || "Failed to delete department.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section className="ok-card">
      <Head icon="object.org" tone="people" title="Departments" tools={<span className="ov-sub ok-num">{departments.length}</span>} />
      <InlineError text={error} onDismiss={() => setError("")} />
      {loading ? (
        <Skeleton kind="row" n={4} />
      ) : loadError ? (
        <ErrorState text="Failed to load departments." onRetry={fetchDepartments} />
      ) : departments.length === 0 ? (
        <Empty icon="object.org" text="No departments yet. Users pick from this list." />
      ) : (
        departments.map((d) => (
          <div key={d.id} className="ok-mini ov-wa-item">
            <ChipIcon icon="object.org" tone="people" />
            {editingId === d.id ? (
              <Field
                className="ok-grow"
                aria-label={`New name for ${d.name}`}
                autoFocus
                value={editingName}
                onChange={(e) => setEditingName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleRename(d.id);
                  if (e.key === "Escape") setEditingId(null);
                }}
              />
            ) : (
              <span className="ok-grow ov-mini-txt">
                <span className="ov-cell-main">{d.name}</span>
                {typeof d.userCount === "number" && <span className="ov-sub">{d.userCount === 1 ? "1 user" : `${d.userCount} users`}</span>}
              </span>
            )}
            <span className="end">
              {editingId === d.id ? (
                <>
                  <IconBtn icon="ui.close" size="sm" label="Cancel" onClick={() => setEditingId(null)} />
                  <IconBtn icon="status.check" size="sm" label={`Save ${editingName || "name"}`} tip="Save" onClick={() => handleRename(d.id)} />
                </>
              ) : (
                <>
                  <IconBtn
                    icon="ui.edit"
                    size="sm"
                    label={`Rename ${d.name}`}
                    tip="Rename"
                    onClick={() => {
                      setEditingId(d.id);
                      setEditingName(d.name);
                      setError("");
                    }}
                  />
                  <IconBtn
                    icon="ui.trash"
                    size="sm"
                    label={`Delete ${d.name}`}
                    tip="Delete"
                    onClick={() => {
                      setDeletingDept(d);
                      setConfirmText("");
                    }}
                  />
                </>
              )}
            </span>
          </div>
        ))
      )}

      <form onSubmit={handleAdd} className="ov-form-actions ov-dept-add">
        <Field className="ok-grow" aria-label="New department name" placeholder="New department name" value={newName} onChange={(e) => setNewName(e.target.value)} />
        <Btn kind="filled" icon="ui.add" type="submit" disabled={!newName.trim()}>
          Add
        </Btn>
      </form>

      <Confirm
        open={!!deletingDept}
        verb="Delete"
        object={deletingDept?.name}
        text={
          deletingDept?.userCount > 0
            ? `${deletingDept.userCount} ${deletingDept.userCount === 1 ? "user moves" : "users move"} to Unspecified. Type Yes to confirm.`
            : "This can’t be undone."
        }
        busy={deleting}
        actionDisabled={deletingDept?.userCount > 0 && confirmText !== "Yes"}
        onCancel={() => setDeletingDept(null)}
        onConfirm={confirmDelete}
      >
        {deletingDept?.userCount > 0 && (
          <Field label="Type Yes" placeholder="Yes" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoComplete="off" />
        )}
      </Confirm>
    </section>
  );
}

/* ── Page ─────────────────────────────────────────────────────────────── */

const TABS = [
  { value: "policies", label: "Policies", icon: "object.policy" },
  { value: "departments", label: "Departments", icon: "object.org" },
  { value: "alerts", label: "Alerts", icon: "ui.bell-ring" },
  { value: "backups", label: "Backups", icon: "ui.archive" },
  { value: "content", label: "Content", icon: "object.doc" },
  { value: "integrations", label: "Integrations", icon: "object.connector" },
];
const TAB_KEYS = TABS.map((t) => t.value);

export default function Settings() {
  // ?tab= lets notifications deep-link (e.g. API key alerts → Integrations).
  const [searchParams] = useSearchParams();
  const initialTab = searchParams.get("tab");
  const [tab, setTab] = useState(TAB_KEYS.includes(initialTab) ? initialTab : "policies");
  // OrkaAuth (Phase 11c): MFA is OrkaAuth's; the force-reset route is gone.
  const { orkaAuth } = useAuth();
  // Follow a new ?tab= while already here (sidebar OS Integrations rows).
  useEffect(() => {
    if (TAB_KEYS.includes(initialTab)) setTab(initialTab);
  }, [initialTab]);

  return (
    <div className="page ov-mpage">
      <div className="page-inner">
        <Tabs idBase="settings" label="Settings" items={TABS} value={tab} onChange={setTab} />
        <TabPanel idBase="settings" value={tab} className="ov-form-stack ov-tabpanel">
          {tab === "policies" ? (
            <>
              <PoliciesTab />
              <SignInBlocksCard />
              {!orkaAuth && <MfaResetCard />}
            </>
          ) : tab === "departments" ? (
            <DepartmentsTab />
          ) : tab === "backups" ? (
            <BackupsTab />
          ) : tab === "content" ? (
            <ContentTab />
          ) : tab === "integrations" ? (
            <IntegrationsTab />
          ) : (
            <AlertsTab />
          )}
        </TabPanel>
      </div>
    </div>
  );
}
