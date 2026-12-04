import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import api from "../lib/api";
import HealthPill from "../components/HealthPill";
import { isNote } from "../lib/entryTypes";
import { entryIcon, entryTone, formatPlatformType } from "./vault/vaultUtils";
import {
  Btn,
  Check,
  ChipIcon,
  Empty,
  ErrorState,
  Field,
  Head,
  Icon,
  IconBtn,
  Popout,
  Skeleton,
  useConfirm,
  usePop,
} from "../components/kit";

/*
 * Collections (Phase 10, ADMIN). Page app: one card, expandable rows. A row
 * opens to its entries as chips that jump to the entry in the Vault. New and
 * Edit open a pop-out; the calls are the same as before (create sends name +
 * description only; edit also sends managerIds). Delete goes through Confirm.
 */

const SHOW_N = 25;

export default function Collections() {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const pop = usePop();
  const [collections, setCollections] = useState([]);
  const [managers, setManagers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [form, setForm] = useState(null); // { id?, name, description, managerIds }
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [error, setError] = useState("");
  const [expandedId, setExpandedId] = useState(null);
  const [showAll, setShowAll] = useState(false);

  const fetchCollections = async () => {
    setLoadError(false);
    try {
      const [{ data: collectionsData }, { data: usersData }] = await Promise.all([api.get("/collections"), api.get("/users")]);
      setCollections(collectionsData);
      setManagers(usersData.filter((u) => u.role === "MANAGER"));
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCollections();
  }, []);

  const openCreate = () => {
    setFormError("");
    setForm({ name: "", description: "", managerIds: [] });
  };
  const openEdit = (c) => {
    setFormError("");
    setForm({ id: c.id, name: c.name, description: c.description || "", managerIds: c.managers?.map((m) => m.id) || [] });
  };

  const handleSubmit = async () => {
    if (!form.name.trim()) {
      setFormError("A name is required.");
      return;
    }
    setSaving(true);
    try {
      if (form.id) {
        await api.patch(`/collections/${form.id}`, { name: form.name, description: form.description, managerIds: form.managerIds });
      } else {
        await api.post("/collections", { name: form.name, description: form.description });
      }
      const label = form.id ? "Collection saved" : "Collection created";
      setForm(null);
      await fetchCollections();
      pop(label);
    } catch {
      setFormError("Failed to save collection");
      pop("Couldn't save", { kind: "failed" });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (c) => {
    if (!(await confirm({ verb: "Delete", object: c.name || "this collection", text: "Its entries stay in the vault, uncategorized." }))) return;
    setError("");
    try {
      await api.delete(`/collections/${c.id}`);
      if (expandedId === c.id) setExpandedId(null);
      await fetchCollections();
      pop("Collection deleted");
    } catch {
      setError("Failed to delete collection");
      pop("Couldn't delete", { kind: "failed" });
    }
  };

  const accountsPanel = (c) =>
    c.accounts?.length > 0 ? (
      <div className="ov-coll-accs">
        {c.accounts.map((a) => (
          <button
            key={a.id}
            type="button"
            className="ov-accbtn"
            onClick={() => navigate(`/vault?select=${a.id}`)}
            data-tip={`Open ${a.name} in the Vault`}
          >
            <ChipIcon icon={entryIcon(a)} tone={entryTone(a)} />
            <span className="ok-grow ov-mini-txt">
              <span className="ok-ell ov-cell-main">{a.name}</span>
              <span className="ov-sub ok-ell">
                {[a.username, formatPlatformType(a.platformType)].filter(Boolean).join(" · ")}
              </span>
            </span>
            {a.healthLabel && !isNote(a) && <HealthPill label={a.healthLabel} />}
            <Icon name="ui.next" size={14} />
          </button>
        ))}
      </div>
    ) : (
      <p className="ov-sub ov-coll-empty">No entries in this collection yet.</p>
    );

  return (
    <div className="page ov-mpage">
      <div className="page-inner">
        {error && (
          <div className="ov-mpage-error" role="alert">
            <span>{error}</span>
            <IconBtn icon="ui.close" size="sm" label="Dismiss" onClick={() => setError("")} />
          </div>
        )}

        <section className="ok-card">
          <Head
            icon="ui.folder-open"
            tone="brand"
            title="Collections"
            tools={
              <Btn kind="filled" size="sm" icon="ui.add" onClick={openCreate}>
                New collection
              </Btn>
            }
          />
          {loading ? (
            <Skeleton kind="row" n={4} />
          ) : loadError ? (
            <ErrorState text="Couldn't load collections." onRetry={fetchCollections} />
          ) : collections.length === 0 ? (
            <Empty
              icon="ui.folder-open"
              text="No collections yet. Group entries so Managers can run them."
              action={{ label: "New collection", icon: "ui.add", onClick: openCreate }}
            />
          ) : (
            <>
              <div className="ov-coll-row ov-coll-head" aria-hidden="true">
                <span>Collection</span>
                <span className="ov-coll-n">Entries</span>
                <span className="ov-coll-mgr">Managers</span>
                <span />
              </div>
              <ul className="ov-coll">
                {(showAll ? collections : collections.slice(0, SHOW_N)).map((c) => {
                    const open = expandedId === c.id;
                    return (
                      <li key={c.id}>
                        <div className="ov-coll-row">
                          <button
                            type="button"
                            className="ov-coll-toggle"
                            aria-expanded={open}
                            aria-controls={`coll-${c.id}`}
                            onClick={() => setExpandedId(open ? null : c.id)}
                          >
                            <Icon name="ui.chev-right" size={16} className="ov-chev" />
                            <ChipIcon icon="ui.folder-open" tone="brand" />
                            <span className="ov-mini-txt">
                              <span className="ov-cell-main ok-ell">{c.name}</span>
                              {c.description && <span className="ov-sub ok-ell">{c.description}</span>}
                            </span>
                          </button>
                          <span className="ov-coll-n ok-num">{c._count?.accounts || 0}</span>
                          <span className="ov-coll-mgr ok-ell">
                            {c.managers?.length > 0 ? c.managers.map((m) => m.name).join(", ") : <span className="ov-sub">None</span>}
                          </span>
                          <span className="ov-row-actions">
                            <IconBtn icon="ui.edit" size="sm" label={`Edit ${c.name}`} tip="Edit" onClick={() => openEdit(c)} />
                            <IconBtn icon="ui.trash" size="sm" label={`Delete ${c.name}`} tip="Delete" onClick={() => handleDelete(c)} />
                          </span>
                        </div>
                        {open && <div id={`coll-${c.id}`}>{accountsPanel(c)}</div>}
                      </li>
                    );
                  })}
              </ul>
              {!showAll && collections.length > SHOW_N && (
                <Btn kind="text" size="sm" className="ok-showall" onClick={() => setShowAll(true)}>
                  Show all {collections.length}
                </Btn>
              )}
            </>
          )}
        </section>
      </div>

      <Popout
        open={!!form}
        onClose={() => !saving && setForm(null)}
        dismissable={!saving}
        icon={form?.id ? "ui.edit" : "ui.add"}
        tone="brand"
        title={form?.id ? `Edit ${form.name || "collection"}` : "New collection"}
        action={form?.id ? "Save changes" : "Create"}
        actionIcon={form?.id ? "ui.save" : "ui.add"}
        actionLoading={saving}
        onSubmit={handleSubmit}
        foot={formError ? <span className="ov-inline-error" role="alert">{formError}</span> : null}
      >
        {form && (
          <div className="ov-form-stack">
            <Field
              label="Name"
              icon="field.f-text"
              required
              autoFocus
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <Field
              label="Description"
              type="textarea"
              icon="field.f-long"
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
            {form.id && (
              <div className="ok-field">
                <label>Managers</label>
                {managers.length === 0 ? (
                  <p className="ov-sub">No managers yet. Set a user's role to Manager on the Users page first.</p>
                ) : (
                  <div className="ov-form-stack">
                    {managers.map((m) => (
                      <Check
                        key={m.id}
                        label={m.name}
                        checked={form.managerIds.includes(m.id)}
                        onChange={(on) =>
                          setForm({
                            ...form,
                            managerIds: on ? [...form.managerIds, m.id] : form.managerIds.filter((id) => id !== m.id),
                          })
                        }
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Popout>
    </div>
  );
}
