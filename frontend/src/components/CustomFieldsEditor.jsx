import React, { useState } from "react";
import { Btn, IconBtn } from "./kit";

const MAX_FIELDS = 20;
let nextKey = 0;
const newKey = () => `cf-${nextKey++}`;

// Editor rows: { key, id, label, value }. `id` is set for fields already
// saved on the entry; their value starts blank and blank means "keep the
// stored value" (the modal never holds saved values), so an admin can
// rename / reorder / delete without retyping secrets.
export const customFieldsFromAccount = (account) =>
  (account?.customFields || []).map((f) => ({ key: newKey(), id: f.id, label: f.label, value: "" }));

// Body for POST/PATCH /accounts — existing + blank value → value: null (keep).
export const customFieldsPayload = (rows) =>
  rows.map((r) => ({
    id: r.id || undefined,
    label: r.label.trim(),
    value: r.id && r.value === "" ? null : r.value,
  }));

// Phase 11: markup on kit inputs/buttons (was the old .input/.btn classes).
export default function CustomFieldsEditor({ fields, onChange }) {
  const [visibleKeys, setVisibleKeys] = useState(() => new Set());

  const update = (key, patch) => onChange(fields.map((f) => (f.key === key ? { ...f, ...patch } : f)));
  const remove = (key) => onChange(fields.filter((f) => f.key !== key));
  const move = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= fields.length) return;
    const next = [...fields];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };
  const add = () => onChange([...fields, { key: newKey(), id: null, label: "", value: "" }]);
  const toggleVisible = (key) =>
    setVisibleKeys((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });

  return (
    <div className="ok-field">
      <label>
        Custom fields <span className="ov-sub ov-inline">(optional; values are encrypted like the password)</span>
      </label>
      {fields.length > 0 && (
        <div className="ov-cfe">
          {fields.map((f, i) => {
            const shown = visibleKeys.has(f.key);
            return (
              <div key={f.key} className="ov-cfe-row">
                <input
                  type="text"
                  required
                  maxLength={64}
                  value={f.label}
                  onChange={(e) => update(f.key, { label: e.target.value })}
                  className="ok-input ov-cfe-label"
                  placeholder="Label, e.g. PIN"
                  aria-label="Field label"
                />
                <div className="ov-pw ov-cfe-value">
                  <input
                    type={shown ? "text" : "password"}
                    required={!f.id}
                    maxLength={4096}
                    value={f.value}
                    onChange={(e) => update(f.key, { value: e.target.value })}
                    className="ok-input ov-pw-input"
                    placeholder={f.id ? "Unchanged; type to replace" : "Value"}
                    autoComplete="new-password"
                    aria-label={`${f.label || "Field"} value`}
                  />
                  <IconBtn
                    icon={shown ? "ui.hide" : "ui.view"}
                    size="sm"
                    className="ov-pw-toggle"
                    label={shown ? "Hide value" : "Show value"}
                    onClick={() => toggleVisible(f.key)}
                  />
                </div>
                <IconBtn icon="ui.up" size="sm" label="Move up" onClick={() => move(i, -1)} disabled={i === 0} />
                <IconBtn icon="ui.down" size="sm" label="Move down" onClick={() => move(i, 1)} disabled={i === fields.length - 1} />
                <IconBtn icon="ui.trash" size="sm" label="Remove field" onClick={() => remove(f.key)} />
              </div>
            );
          })}
        </div>
      )}
      {fields.length < MAX_FIELDS && (
        <div>
          <Btn kind="outlined" size="sm" icon="ui.add" onClick={add}>
            Add field
          </Btn>
        </div>
      )}
    </div>
  );
}
