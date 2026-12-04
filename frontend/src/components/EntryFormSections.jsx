import React, { useId } from "react";
import { Btn, Field, Icon, IconBtn, Seg, Tag, Toggle } from "./kit";
import { CLEARANCE_TIERS } from "../lib/clearance";
import { ENTRY_TYPES, NOTE_MAX_LENGTH } from "../lib/entryTypes";
import CustomFieldsEditor from "./CustomFieldsEditor";

/*
 * The banded add/edit entry form (plan Phase 8 §5; kit BandForm, V12).
 * AddEntryModal and EditEntryModal own the state and the submit; this only
 * lays the fields out in sections and says which fields the API requires
 * (`needs`), so the progress bar and the "To finish" list match what the
 * server will accept. Login vs Secure note changes the sections
 * (lib/entryTypes.js), exactly as the old single-column modals did.
 */

// Unchanged from the pre-Phase 8 modals (moved here so Add and Edit share it).
export function generatePassword() {
  const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*()_+";
  let generated = "";
  for (let i = 0; i < 16; i++) {
    generated += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  // Ensure at least one uppercase, lowercase, number, and special char
  const hasUpper = /[A-Z]/.test(generated);
  const hasLower = /[a-z]/.test(generated);
  const hasNum = /[0-9]/.test(generated);
  const hasSpec = /[^A-Za-z0-9]/.test(generated);
  if (!hasUpper || !hasLower || !hasNum || !hasSpec) {
    return generatePassword(); // recursive retry if it doesn't meet criteria
  }
  return generated;
}

const ROTATION_OPTIONS = [
  { value: "MONTHLY", label: "Monthly" },
  { value: "FOUR_MONTHS", label: "Every 4 months" },
  { value: "ANNUALLY", label: "Annually" },
  { value: "MANUAL", label: "Manual only" },
];

function PasswordField({ label, value, onChange, need, placeholder, hint, show, onToggleShow, onGenerate }) {
  const id = useId();
  return (
    <div className="ok-field">
      <label htmlFor={id}>
        <Icon name="ui.lock" size={14} />
        {label}
        {need && <b className="req" aria-hidden="true">*</b>}
      </label>
      <div className="ok-row-flex">
        <span className="ok-inwrap ok-grow">
          <input
            id={id}
            className="ok-input ov-mono"
            type={show ? "text" : "password"}
            value={value}
            onChange={onChange}
            placeholder={placeholder}
            autoComplete="new-password"
            required={!!need}
            {...(need ? { "data-need": label } : {})}
          />
        </span>
        <IconBtn icon={show ? "ui.hide" : "ui.view"} label={show ? "Hide password" : "Show password"} onClick={onToggleShow} />
        <Btn kind="outlined" size="sm" icon="ui.sync" onClick={onGenerate}>Generate</Btn>
      </div>
      {hint && <span className="ok-hint">{hint}</span>}
    </div>
  );
}

function QrField({ need, note, onFile }) {
  const id = useId();
  return (
    <div className="ok-field">
      <label htmlFor={id}>
        <Icon name="field.f-image" size={14} />
        Authenticator QR code
        {need && <b className="req" aria-hidden="true">*</b>}
      </label>
      <input id={id} type="file" accept="image/*" onChange={onFile} className="ov-file" />
      {note && <span className="ok-hint">{note}</span>}
    </div>
  );
}

/*
 *  mode           "add" | "edit"
 *  formData, set  the modal's state and a (key, value) or (patch) setter
 *  entryType      LOGIN | SECURE_NOTE
 *  onTypeChange   add only (type is read-only in edit)
 *  account        edit only (hasTotpQr)
 *  requireTotpQr  the REQUIRE_TOTP_QR policy
 */
export function buildEntrySections({
  mode,
  formData,
  set,
  entryType,
  onTypeChange,
  account,
  collections,
  requireTotpQr,
  customFields,
  setCustomFields,
  showPassword,
  setShowPassword,
}) {
  const isEdit = mode === "edit";
  const isNoteEntry = entryType === "SECURE_NOTE";
  const qrRequired =
    !isNoteEntry &&
    requireTotpQr &&
    formData.platformType === "GOOGLE_WORKSPACE" &&
    !(isEdit && account?.hasTotpQr);
  const passwordNeeded = !isEdit && !isNoteEntry && !formData.isGoogleSSO;
  const noteNeeded = !isEdit && isNoteEntry;

  const basics = {
    title: "Basics",
    tone: "brand",
    hint: "What it is",
    needs: [
      { label: "Name", filled: !!formData.name.trim() },
      ...(!isNoteEntry ? [{ label: "Username", filled: !!formData.username.trim() }] : []),
    ],
    body: (
      <div className="ok-stack">
        {isEdit ? (
          <div className="ov-readonly">
            <span className="ok-kicker">Type</span>
            <Tag icon={ENTRY_TYPES[entryType]?.icon}>{ENTRY_TYPES[entryType]?.label || "Login"}</Tag>
            <span className="ov-muted-note">Fixed after creation</span>
          </div>
        ) : (
          <div className="ov-readonly">
            <span className="ok-kicker">Type</span>
            <Seg
              label="Entry type"
              value={entryType}
              onChange={onTypeChange}
              items={Object.entries(ENTRY_TYPES).map(([type, info]) => ({ value: type, label: info.label, icon: info.icon }))}
            />
          </div>
        )}
        <div className="ok-grid2">
          <Field
            label="Name"
            icon="field.f-text"
            need
            required
            value={formData.name}
            onChange={(e) => set("name", e.target.value)}
            placeholder="e.g. HubSpot CRM"
          />
          <Field
            label="Platform"
            type="select"
            icon="field.f-choice"
            value={formData.platformType}
            onChange={(e) => set("platformType", e.target.value)}
            options={[
              { value: "THIRD_PARTY", label: "Third party tool" },
              { value: "GOOGLE_WORKSPACE", label: "Google Workspace" },
            ]}
          />
        </div>
        {!isNoteEntry && (
          <Field
            label="Username / email"
            icon="ui.profile"
            need="Username"
            required
            value={formData.username}
            onChange={(e) => set("username", e.target.value)}
            autoComplete="off"
          />
        )}
        <Field
          label="Notes"
          type="textarea"
          icon="field.f-long"
          rows={2}
          value={formData.notes}
          onChange={(e) => set("notes", e.target.value)}
          placeholder="Optional notes or URLs (put backup codes in a custom field)"
        />
      </div>
    ),
  };

  let secretBody;
  if (isNoteEntry) {
    secretBody = (
      <div className="ok-stack">
        <Field
          label={isEdit ? "New note" : "Note"}
          type="textarea"
          icon="object.note"
          need={noteNeeded ? "Note" : undefined}
          required={noteNeeded}
          rows={6}
          maxLength={NOTE_MAX_LENGTH}
          inputClassName="ov-mono"
          value={formData.password}
          onChange={(e) => set("password", e.target.value)}
          placeholder={isEdit ? "Type the full replacement note…" : "Encrypted like a password; only visible through Reveal."}
          hint={
            isEdit
              ? "Leave blank to keep the current note."
              : `${formData.password.length.toLocaleString()} / ${NOTE_MAX_LENGTH.toLocaleString()}`
          }
        />
      </div>
    );
  } else if (formData.isGoogleSSO) {
    secretBody = <p className="ov-muted-note">No password: this entry signs in with its Google account (Two-factor / SSO below).</p>;
  } else {
    secretBody = (
      <PasswordField
        label={isEdit ? "New password" : "Password"}
        value={formData.password}
        onChange={(e) => set("password", e.target.value)}
        need={passwordNeeded}
        placeholder={isEdit ? "Type a new password…" : ""}
        hint={isEdit ? "Leave blank to keep the current password." : undefined}
        show={showPassword}
        onToggleShow={() => setShowPassword(!showPassword)}
        onGenerate={() => {
          set("password", generatePassword());
          setShowPassword(true);
        }}
      />
    );
  }

  const secret = {
    title: "Secret",
    tone: "error",
    hint: isNoteEntry ? "The note itself" : "Encrypted, never shown in lists",
    needs: passwordNeeded
      ? [{ label: "Password", filled: !!formData.password }]
      : noteNeeded
        ? [{ label: "Note", filled: !!formData.password }]
        : [],
    filled: isEdit || formData.isGoogleSSO || !!formData.password,
    body: secretBody,
  };

  const access = {
    title: "Access & rotation",
    tone: "work",
    hint: "Who can see it and how often it changes",
    filled: true,
    body: (
      <div className="ok-stack">
        <Field
          label="Collection"
          type="select"
          icon="ui.folder-open"
          value={formData.collectionId}
          onChange={(e) => set("collectionId", e.target.value)}
          placeholder="None"
          options={(collections || []).map((c) => ({ value: c.id, label: c.name }))}
        />
        <div className="ok-grid2">
          <Field
            label="Required clearance"
            type="select"
            icon="progress.shield"
            value={formData.requiredClearance}
            onChange={(e) => set("requiredClearance", e.target.value)}
            placeholder="No requirement"
            options={CLEARANCE_TIERS}
          />
          {!isNoteEntry && (
            <Field
              label="Rotation cycle"
              type="select"
              icon="ui.sync"
              value={formData.refreshCycle}
              onChange={(e) => set("refreshCycle", e.target.value)}
              options={ROTATION_OPTIONS}
            />
          )}
        </div>
      </div>
    ),
  };

  const custom = {
    title: "Custom fields",
    tone: "knowledge",
    hint: "Extra secrets, revealed with the password",
    filled: customFields.length > 0,
    body: <CustomFieldsEditor fields={customFields} onChange={setCustomFields} />,
  };

  const sections = [basics, secret, access, custom];

  if (!isNoteEntry) {
    const qrNote = formData.totpQrBase64
      ? isEdit ? "New image selected." : "Image uploaded."
      : isEdit && account?.hasTotpQr
        ? "Existing QR code on file; it will be kept unless you upload a new one."
        : qrRequired
          ? "Required for Google Workspace entries."
          : "Optional.";
    sections.push({
      title: "Two-factor / SSO",
      tone: "insight",
      hint: "Authenticator and Google sign-in",
      needs: qrRequired ? [{ label: "QR code", filled: !!formData.totpQrBase64 }] : [],
      filled: formData.isGoogleSSO || !!formData.totpQrBase64 || (isEdit && !!account?.hasTotpQr),
      body: (
        <div className="ok-stack">
          <Toggle
            showLabel
            label="Sign in via Google account (no password required)"
            on={formData.isGoogleSSO}
            onChange={(on) => set({ isGoogleSSO: on, password: "" })}
          />
          <QrField
            need={qrRequired}
            note={qrNote}
            onFile={(e) => {
              const file = e.target.files[0];
              if (file) {
                const reader = new FileReader();
                reader.onloadend = () => set("totpQrBase64", reader.result);
                reader.readAsDataURL(file);
              }
            }}
          />
        </div>
      ),
    });
  }

  return sections;
}
