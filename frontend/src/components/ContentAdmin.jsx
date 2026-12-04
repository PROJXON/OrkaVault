import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import api from "../lib/api";
import { formatDateTime, formatVersion, useContentState } from "../lib/content";
import { legalPath, reacceptLabel } from "../lib/contentRegistry";
import ContentMarkdown from "./ContentMarkdown";
import { InlineLegalLink } from "./LegalLinks";
import LineDiff, { diffStats } from "./LineDiff";
import { Btn, Check, ChipIcon, ErrorState, Field, Head, Icon, Popout, Skeleton, Tag, useConfirm, usePop } from "./kit";
import { LegalDraftBanner } from "../pages/legal/LegalLayout";

// Settings → Content (Phase 4b, ADMIN; restyled on the kit in Phase 10,
// behaviour unchanged, R14). Every policy page and legal banner is edited
// here. Edits autosave to a draft that users never see; only the publish
// buttons change what users see:
//   policies: "Publish & require re-acceptance" (primary) or "Publish minor
//             fix" (no re-prompt, for typos/formatting/links);
//   banners:  "Publish".
// Published versions are immutable; "Start draft from this version" is how
// old text is restored (it publishes again as a new version).
// The server enforces all of this (routes/content.ts); this is UX.

const AUTOSAVE_MS = 800;
const MINOR_FIX_SOFT_LIMIT = 10; // changed lines before "this looks like more than a minor fix"

function Modal({ title, icon = "object.doc", onClose, children, footer }) {
  return (
    <Popout
      open
      wide
      icon={icon}
      tone="brand"
      title={title}
      onClose={onClose}
      closeOnly={!footer}
      footer={footer ? <footer>{footer}</footer> : undefined}
    >
      <div className="ov-form-stack">{children}</div>
    </Popout>
  );
}

const BADGE_TONE = { neutral: "neutral", warn: "warning", info: "brand", ok: "success" };
function Badge({ tone = "neutral", children }) {
  return <Tag tone={BADGE_TONE[tone] || "neutral"}>{children}</Tag>;
}

function Warning({ children }) {
  return (
    <div className="ov-note" style={{ "--tone": "var(--warning-text)" }}>
      <span className="ov-note-row">
        <Icon name="status.attention" size={16} />
        <span>{children}</span>
      </span>
    </div>
  );
}

function Preview({ isPolicy, title, body, draftBanner }) {
  if (!isPolicy) {
    return (
      <div className="ov-preview ov-preview-inline">
        <ContentMarkdown variant="inline">{body}</ContentMarkdown>
      </div>
    );
  }
  return (
    <div className="legal-prose ov-preview ov-preview-page">
      <h1>{title || "Untitled"}</h1>
      {draftBanner && <LegalDraftBanner />}
      <ContentMarkdown>{body}</ContentMarkdown>
    </div>
  );
}

// ─── Publish dialog ────────────────────────────────────────────────────

function PublishDialog({ mode, entry, title, currentBody, draft, hasTbd, activeUsers, onClose, onPublished }) {
  const isPolicy = entry.kind === "policy";
  const [changeNote, setChangeNote] = useState("");
  const [allowTbd, setAllowTbd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const stats = useMemo(() => diffStats(currentBody, draft.body), [currentBody, draft.body]);

  const needsTbdConfirm = isPolicy && !draft.draftBanner && hasTbd;
  const looksBig = mode === "minor" && (stats.changed > MINOR_FIX_SOFT_LIMIT || stats.headingChanged);
  const canSubmit = !submitting && changeNote.trim().length > 0 && changeNote.length <= 300 && (!needsTbdConfirm || allowTbd);

  const heading =
    mode === "reaccept" ? reacceptLabel(entry.acceptance) : mode === "minor" ? "Publish minor fix" : `Publish ${entry.label}`;

  let summary;
  if (mode === "reaccept") {
    if (entry.acceptance === "consent") {
      summary = "Everyone will see the cookie consent bar again and must make a new choice. Takes effect immediately.";
    } else if (entry.acceptance === "notice") {
      summary = `All ${activeUsers} active users will see the updated ${title} and must acknowledge it before they can continue. Takes effect immediately.`;
    } else {
      summary = `All ${activeUsers} active users will see "Our ${title} has changed" and must accept before they can continue. Takes effect immediately.`;
    }
  } else if (mode === "minor") {
    summary =
      "Users will see the corrected text immediately but will NOT be asked to accept again. Use this only for typos, formatting or broken links, not changes to what the policy says.";
  } else {
    summary = "The new text is shown to everyone from their next page load.";
  }

  const submit = async () => {
    setSubmitting(true);
    setError("");
    try {
      const payload = { changeNote: changeNote.trim() };
      if (isPolicy) {
        payload.requiresReacceptance = mode === "reaccept";
        payload.draftBanner = draft.draftBanner;
        payload.allowTbd = allowTbd;
      }
      const { data } = await api.post(`/content/${entry.key}/publish`, payload);
      onPublished(data);
    } catch (e) {
      setError(e.response?.data?.error || "Publishing failed.");
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={heading}
      icon={mode === "reaccept" ? "object.policy" : "ui.send"}
      onClose={submitting ? () => {} : onClose}
      footer={
        <>
          {error && (
            <span className="foot-x ov-inline-error" role="alert">
              {error}
            </span>
          )}
          <Btn kind="text" onClick={onClose} disabled={submitting}>
            Cancel
          </Btn>
          <Btn kind="filled" icon="ui.send" onClick={submit} disabled={!canSubmit} loading={submitting}>
            {mode === "reaccept" ? "Publish and re-prompt users" : "Publish now"}
          </Btn>
        </>
      }
    >
      <p className="ov-cell-main">{summary}</p>

      <Field
        label={
          mode === "reaccept"
            ? 'Change note (shown to users as "What changed")'
            : mode === "minor"
              ? "Change note (internal: what was fixed)"
              : "Change note (internal)"
        }
        type="textarea"
        icon="field.f-long"
        rows={2}
        maxLength={300}
        value={changeNote}
        onChange={(e) => setChangeNote(e.target.value)}
        placeholder={mode === "reaccept" ? "e.g. Added the hosting region" : "e.g. Fixed a broken link"}
        hint={`${changeNote.length}/300`}
      />

      {looksBig && (
        <Warning>
          This looks like more than a minor fix ({stats.changed} changed lines{stats.headingChanged ? ", headings added or removed" : ""}).
          Consider requiring re-acceptance instead.
        </Warning>
      )}

      {needsTbdConfirm && (
        <>
          <Warning>The text still contains [TBD] placeholders and the DRAFT banner is off.</Warning>
          <Check label="Publish with the placeholders anyway" checked={allowTbd} onChange={setAllowTbd} />
        </>
      )}

      <div>
        <div className="ok-kicker ov-home-kick">Changes from the published version</div>
        <LineDiff from={currentBody} to={draft.body} />
      </div>
    </Modal>
  );
}

// ─── History ───────────────────────────────────────────────────────────

function HistoryPanel({ entry, reloadKey, onRestore }) {
  const isPolicy = entry.kind === "policy";
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState([]);
  const [viewing, setViewing] = useState(null);
  const [comparing, setComparing] = useState(null);

  useEffect(() => {
    setError("");
    api
      .get(`/content/${entry.key}/history`)
      .then(({ data }) => setRows(data))
      .catch((e) => setError(e.response?.data?.error || "Failed to load history."));
  }, [entry.key, reloadKey]);

  const fetchVersion = async (version) => (await api.get(`/content/${entry.key}/versions/${encodeURIComponent(version)}`)).data;

  const toggle = (version) => setSelected((s) => (s.includes(version) ? s.filter((v) => v !== version) : [...s, version].slice(-2)));

  const view = async (row) => {
    try {
      setViewing(await fetchVersion(row.version));
    } catch {
      setError("Failed to load that version.");
    }
  };

  const compare = async () => {
    try {
      const [a, b] = await Promise.all(selected.map(fetchVersion));
      const [older, newer] = new Date(a.publishedAt) <= new Date(b.publishedAt) ? [a, b] : [b, a];
      setComparing({ older, newer });
    } catch {
      setError("Failed to load those versions.");
    }
  };

  const restore = async (row) => {
    try {
      onRestore(await fetchVersion(row.version));
    } catch {
      setError("Failed to load that version.");
    }
  };

  return (
    <div className="ov-content-history">
      <Head
        icon="ui.history"
        tone="neutral"
        title="Published versions"
        tools={
          <Btn
            size="sm"
            kind="outlined"
            icon="object.merge"
            disabled={selected.length !== 2}
            onClick={compare}
            data-tip="Tick two versions to compare them"
          >
            Compare selected
          </Btn>
        }
      />
      {error && <p className="ov-inline-error">{error}</p>}
      {!rows ? (
        <Skeleton kind="row" n={3} />
      ) : (
        <ul>
          {rows.map((r, i) => (
            <li key={r.version} className="ok-mini ov-wa-item">
              <Check
                label={<span className="ok-sr">Select version {formatVersion(r.version)} to compare</span>}
                checked={selected.includes(r.version)}
                onChange={() => toggle(r.version)}
              />
              <span className="ok-grow ov-mini-txt">
                <span className="ok-row-flex ov-wrap">
                  <span className="ov-cell-main">{formatVersion(r.version)}</span>
                  {isPolicy ? r.requiresReacceptance ? <Badge tone="info">Re-acceptance</Badge> : <Badge>Minor fix</Badge> : null}
                  {i === 0 && <Badge tone="ok">Current</Badge>}
                </span>
                <span className="ov-notes">{r.changeNote}</span>
                <span className="ov-sub">
                  {r.publishedBy ? `by ${r.publishedBy}` : "seeded"}
                  {isPolicy && entry.acceptance !== "consent" && ` · accepted by ${r.acceptedBy} user${r.acceptedBy === 1 ? "" : "s"}`}
                  {` · sha256 ${r.bodySha256.slice(0, 12)}…`}
                </span>
              </span>
              <span className="end">
                <Btn kind="text" size="sm" icon="ui.view" onClick={() => view(r)}>
                  View
                </Btn>
                <Btn kind="text" size="sm" icon="ui.undo" onClick={() => restore(r)} data-tip="Copy this text into the draft">
                  Start draft from this
                </Btn>
              </span>
            </li>
          ))}
        </ul>
      )}

      {viewing && (
        <Modal title={`Version ${formatVersion(viewing.version)}`} icon="ui.view" onClose={() => setViewing(null)}>
          <Preview isPolicy={isPolicy} title={viewing.title} body={viewing.body} draftBanner={viewing.draftBanner} />
        </Modal>
      )}
      {comparing && (
        <Modal
          title={`Compare ${formatVersion(comparing.older.version)} → ${formatVersion(comparing.newer.version)}`}
          icon="object.merge"
          onClose={() => setComparing(null)}
        >
          {comparing.older.title !== comparing.newer.title && (
            <p className="ov-notes">
              Title: <s>{comparing.older.title}</s> → {comparing.newer.title}
            </p>
          )}
          <LineDiff from={comparing.older.body} to={comparing.newer.body} maxHeight={560} />
        </Modal>
      )}
    </div>
  );
}

// ─── Editor ────────────────────────────────────────────────────────────

function ContentEditor({ entry, activeUsers, onBack, onChanged }) {
  const isPolicy = entry.kind === "policy";
  const { refreshContent } = useContentState();
  const confirm = useConfirm();
  const pop = usePop();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [current, setCurrent] = useState(null);
  const [fields, setFields] = useState({ title: "", body: "", draftBanner: false });
  const [draftInfo, setDraftInfo] = useState(null);
  const [meta, setMeta] = useState({ staleBase: false, changed: false, warnings: null });
  const [saveState, setSaveState] = useState("idle"); // idle | pending | saving | saved | error
  const [saveError, setSaveError] = useState("");
  const [dialog, setDialog] = useState(null); // "reaccept" | "minor" | "publish"
  const [historyKey, setHistoryKey] = useState(0);
  const [notice, setNotice] = useState("");
  const seq = useRef(0);
  const timer = useRef(null);

  const applyDraftResponse = (data) => {
    setCurrent(data.current);
    setDraftInfo(data.draft ? { updatedAt: data.draft.updatedAt, updatedBy: data.draft.updatedBy?.name ?? null } : null);
    setMeta({ staleBase: data.staleBase, changed: data.changed, warnings: data.warnings });
  };

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const { data } = await api.get(`/content/${entry.key}/draft`);
      applyDraftResponse(data);
      const src = data.draft || data.current || {};
      setFields({ title: src.title || "", body: src.body || "", draftBanner: !!src.draftBanner });
      setSaveState("idle");
    } catch (e) {
      setLoadError(e.response?.data?.error || "Failed to load.");
    } finally {
      setLoading(false);
    }
  }, [entry.key]);

  useEffect(() => {
    load();
    return () => clearTimeout(timer.current);
  }, [load]);

  const save = async (next) => {
    const mySeq = ++seq.current;
    setSaveState("saving");
    try {
      const { data } = await api.put(`/content/${entry.key}/draft`, next);
      if (mySeq !== seq.current) return;
      applyDraftResponse(data);
      setSaveState("saved");
      setSaveError("");
      onChanged();
    } catch (e) {
      if (mySeq !== seq.current) return;
      setSaveState("error");
      setSaveError(e.response?.data?.error || "Couldn't save the draft.");
    }
  };

  const edit = (patch) => {
    const next = { ...fields, ...patch };
    setFields(next);
    setNotice("");
    clearTimeout(timer.current);
    if (next.body.length > entry.maxLength) {
      setSaveState("error");
      setSaveError(`Too long: the limit is ${entry.maxLength.toLocaleString()} characters.`);
      return;
    }
    setSaveState("pending");
    timer.current = setTimeout(() => save(next), AUTOSAVE_MS);
  };

  const discard = async () => {
    if (!(await confirm({ verb: "Discard draft of", action: "Discard", object: entry.label, keepLabel: "Keep draft", text: "The published version stays as it is." }))) return;
    clearTimeout(timer.current);
    seq.current++;
    try {
      await api.delete(`/content/${entry.key}/draft`);
      setNotice("Draft discarded.");
      pop("Draft discarded");
      await load();
      onChanged();
    } catch (e) {
      setSaveError(e.response?.data?.error || "Couldn't discard the draft.");
    }
  };

  const restore = async (version) => {
    if (
      draftInfo &&
      !(await confirm({
        verb: "Replace draft of",
        action: "Replace",
        object: entry.label,
        keepLabel: "Keep draft",
        icon: "ui.undo",
        text: `Your current draft is replaced with the text of version ${formatVersion(version.version)}.`,
      }))
    )
      return;
    const next = {
      title: version.title || fields.title,
      body: version.body,
      draftBanner: !!version.draftBanner,
    };
    setFields(next);
    clearTimeout(timer.current);
    setNotice(`Draft started from version ${formatVersion(version.version)}. Publish it to make it current again.`);
    save(next);
  };

  const onPublished = async (published) => {
    setDialog(null);
    setNotice(`Published version ${formatVersion(published.version)}.`);
    pop(`Published ${formatVersion(published.version)}`);
    await load();
    setHistoryKey((k) => k + 1);
    onChanged();
    refreshContent();
  };

  const busy = saveState === "pending" || saveState === "saving";
  const canPublish = !!draftInfo && meta.changed && !busy && saveState !== "error";
  const warnings = meta.warnings;
  const publicPath = legalPath(entry.key);

  if (loading && !current && !loadError) {
    return (
      <section className="ok-card">
        <Skeleton kind="row" n={6} />
      </section>
    );
  }

  return (
    <section className="ok-card">
      <header className="ov-content-head">
        <Btn kind="text" size="sm" icon="ui.left" onClick={onBack}>
          All content
        </Btn>
        <ChipIcon icon={isPolicy ? "object.policy" : "object.announce"} tone="brand" />
        <div className="ok-grow ov-mini-txt">
          <h3 className="ok-h3">{entry.label}</h3>
          <span className="ov-sub">
            {draftInfo ? (
              <>
                <b className="ov-draft-flag">Editing draft</b>: users still see version {current ? formatVersion(current.version) : "none"}
              </>
            ) : (
              <>No draft. Edits create one; users keep seeing version {current ? formatVersion(current.version) : "none"} until you publish.</>
            )}
            {publicPath && current && (
              <>
                {" · "}
                <InlineLegalLink to={publicPath}>View live page</InlineLegalLink>
              </>
            )}
          </span>
        </div>
        <span className="ov-sub" aria-live="polite">
          {saveState === "pending" || saveState === "saving"
            ? "Saving…"
            : saveState === "saved"
              ? "Draft saved"
              : draftInfo
                ? `Last edited ${formatDateTime(draftInfo.updatedAt)}${draftInfo.updatedBy ? ` by ${draftInfo.updatedBy}` : ""}`
                : ""}
        </span>
      </header>

      <div className="ov-form-stack">
        {loadError && <ErrorState text={loadError} onRetry={load} />}
        {notice && (
          <p className="ov-ok-note" role="status">
            <Icon name="status.check" size={14} /> {notice}
          </p>
        )}
        {saveState === "error" && saveError && (
          <div className="ov-mpage-error" role="alert">
            <span>{saveError}</span>
          </div>
        )}

        {meta.staleBase && (
          <Warning>
            A new version ({current ? formatVersion(current.version) : "?"}) was published after this draft was started, so the draft may
            be missing those changes. Check the diff before publishing, or discard the draft and start again.
          </Warning>
        )}
        {warnings?.missingAnchors?.length > 0 && (
          <Warning>
            Other screens link to {warnings.missingAnchors.map((a) => `#${a}`).join(", ")}. Keep a heading with that id, e.g.{" "}
            <code>## Heading {`{#${warnings.missingAnchors[0]}}`}</code>. Publishing is blocked until it's back.
          </Warning>
        )}
        {isPolicy && warnings?.hasTbd && !fields.draftBanner && (
          <Warning>The text still contains [TBD] placeholders while the DRAFT banner is off. Publishing will ask you to confirm.</Warning>
        )}

        {isPolicy && (
          <div className="ov-content-title">
            <Field
              className="ok-grow"
              label="Title"
              icon="field.f-text"
              value={fields.title}
              maxLength={200}
              onChange={(e) => edit({ title: e.target.value })}
            />
            <Check label="Show DRAFT banner" checked={fields.draftBanner} onChange={(on) => edit({ draftBanner: on })} />
          </div>
        )}

        <div className="ov-content-edit">
          <Field
            label="Markdown"
            type="textarea"
            icon="field.f-long"
            value={fields.body}
            onChange={(e) => edit({ body: e.target.value })}
            rows={isPolicy ? 24 : 6}
            spellCheck
            inputClassName="ov-mono ov-md-input"
            hint={
              <>
                {fields.body.length.toLocaleString()}/{entry.maxLength.toLocaleString()} characters · Markdown with tables; HTML and images
                are not rendered. Use <code>{"{#id}"}</code> after a heading to fix its anchor.
              </>
            }
          />
          <div className="ok-field">
            <label>
              <Icon name="ui.view" size={14} />
              Preview
            </label>
            <Preview isPolicy={isPolicy} title={fields.title} body={fields.body} draftBanner={fields.draftBanner} />
          </div>
        </div>

        <div className="ov-content-actions">
          {draftInfo && (
            <Btn kind="text" icon="ui.trash" className="ov-danger-text" onClick={discard}>
              Discard draft
            </Btn>
          )}
          <span className="ok-grow" />
          {!canPublish && (
            <span className="ov-sub">
              {busy ? "Saving…" : !draftInfo ? "No draft to publish" : !meta.changed ? "Draft matches the published version" : ""}
            </span>
          )}
          {isPolicy ? (
            <>
              <Btn kind="outlined" icon="ui.edit" disabled={!canPublish} onClick={() => setDialog("minor")}>
                Publish minor fix
              </Btn>
              <Btn kind="filled" icon="object.policy" disabled={!canPublish} onClick={() => setDialog("reaccept")}>
                {reacceptLabel(entry.acceptance)}
              </Btn>
            </>
          ) : (
            <Btn kind="filled" icon="ui.send" disabled={!canPublish} onClick={() => setDialog("publish")}>
              Publish
            </Btn>
          )}
        </div>

        <HistoryPanel entry={entry} reloadKey={historyKey} onRestore={restore} />
      </div>

      {dialog && (
        <PublishDialog
          mode={dialog}
          entry={entry}
          title={fields.title || current?.title || entry.label}
          currentBody={current?.body ?? ""}
          draft={fields}
          hasTbd={!!warnings?.hasTbd}
          activeUsers={activeUsers}
          onClose={() => setDialog(null)}
          onPublished={onPublished}
        />
      )}
    </section>
  );
}

// ─── List ──────────────────────────────────────────────────────────────

function ContentRow({ item, onEdit }) {
  return (
    <li className="ok-mini ov-wa-item">
      <span className="ok-grow ov-mini-txt">
        <span className="ok-row-flex ov-wrap">
          <span className="ov-cell-main">{item.label}</span>
          <code className="ov-sub ov-mono">{item.key}</code>
          {item.draft && <Badge tone="warn">Draft, not published</Badge>}
        </span>
        <span className="ov-sub">
          {item.current ? (
            <>
              Version {formatVersion(item.current.version)}
              {item.kind === "policy" && !item.current.requiresReacceptance && " (minor fix)"}
            </>
          ) : (
            "Not published yet"
          )}
          {item.draft && ` · draft last edited ${formatDateTime(item.draft.updatedAt)}${item.draft.updatedBy ? ` by ${item.draft.updatedBy}` : ""}`}
        </span>
      </span>
      <span className="end">
        <Btn kind="outlined" size="sm" icon="ui.edit" onClick={() => onEdit(item.key)}>
          Edit
        </Btn>
      </span>
    </li>
  );
}

export default function ContentTab() {
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState("");
  const [selectedKey, setSelectedKey] = useState(null);

  const loadSummary = useCallback(async () => {
    try {
      const { data } = await api.get("/content/admin/summary");
      setSummary(data);
      setError("");
    } catch (e) {
      setError(e.response?.data?.error || "Failed to load content.");
    }
  }, []);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const entry = summary?.items.find((i) => i.key === selectedKey);
  if (entry) {
    return (
      <ContentEditor
        entry={entry}
        activeUsers={summary.activeUsers}
        onBack={() => {
          setSelectedKey(null);
          loadSummary();
        }}
        onChanged={loadSummary}
      />
    );
  }

  // Drafts are never shown to users; only a publish button changes what they see.
  const groups = [
    { kind: "policy", label: "Policies", icon: "object.policy" },
    { kind: "banner", label: "Banners", icon: "object.announce" },
  ];

  if (!summary) {
    return (
      <section className="ok-card">
        {error ? <ErrorState text={error} onRetry={loadSummary} /> : <Skeleton kind="row" n={5} />}
      </section>
    );
  }

  return groups.map((g) => (
    <section key={g.kind} className="ok-card">
      <Head icon={g.icon} tone="brand" title={g.label} />
      <ul>
        {summary.items
          .filter((i) => i.kind === g.kind)
          .map((item) => (
            <ContentRow key={item.key} item={item} onEdit={setSelectedKey} />
          ))}
      </ul>
    </section>
  ));
}
