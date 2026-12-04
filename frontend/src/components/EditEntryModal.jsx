import React, { useState, useEffect } from "react";
import api from "../lib/api";
import { customFieldsFromAccount, customFieldsPayload } from "./CustomFieldsEditor";
import { buildEntrySections } from "./EntryFormSections";
import { BandForm, ErrorState, FormFoot, FormHead, Popout, scoreBands } from "./kit";
import { entryTypeInfo, isNote } from "../lib/entryTypes";

// Edit a vault entry (Phase 8 §5): the add form's pop-out with the type
// read-only and Save bottom right. The PATCH payload rules (blank password
// / QR = keep the current one; notes drop login-only fields) are unchanged.
export default function EditEntryModal({ isOpen, onClose, onSuccess, account, collections }) {
  const [formData, setFormData] = useState({
    name: "",
    username: "",
    platformType: "THIRD_PARTY",
    password: "", // Blank by default, only sent if changed
    notes: "",
    collectionId: "",
    refreshCycle: "FOUR_MONTHS",
    totpQrBase64: "", // Optional, only updated if set
    isGoogleSSO: false,
    requiredClearance: "",
  });
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [requireTotpQr, setRequireTotpQr] = useState(true);
  const [customFields, setCustomFields] = useState([]);

  useEffect(() => {
    if (account) {
      setFormData({
        name: account.name,
        username: account.username,
        platformType: account.platformType,
        refreshCycle: account.refreshCycle,
        notes: account.notes || "",
        collectionId: account.collectionId || "",
        password: "", // leave blank unless editing
        totpQrBase64: "", // start blank, will be uploaded if needed
        isGoogleSSO: account.isGoogleSSO || false,
        requiredClearance: account.requiredClearance || "",
      });
      setCustomFields(customFieldsFromAccount(account));
      setError("");
      setShowPassword(false);
      api
        .get("/policies")
        .then(({ data }) => {
          const policy = data.find((p) => p.name === "REQUIRE_TOTP_QR");
          setRequireTotpQr(!policy || policy.value !== "false");
        })
        .catch(() => setRequireTotpQr(true));
    }
  }, [account]);

  if (!isOpen || !account) return null;

  // Type is fixed after creation; notes hide every login-only field.
  const isNoteEntry = isNote(account);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (
      !isNoteEntry &&
      requireTotpQr &&
      formData.platformType === "GOOGLE_WORKSPACE" &&
      !account.hasTotpQr &&
      !formData.totpQrBase64
    ) {
      setError("An Authenticator QR Code is required for Google Workspace accounts.");
      return;
    }

    setLoading(true);
    setError("");

    // Only send password if they typed a new one
    const payload = { ...formData };
    if (!payload.password) {
      delete payload.password;
    }
    if (!payload.totpQrBase64) {
      delete payload.totpQrBase64;
    }
    if (isNoteEntry) {
      delete payload.username;
      delete payload.refreshCycle;
      delete payload.isGoogleSSO;
      delete payload.totpQrBase64;
    }
    payload.customFields = customFieldsPayload(customFields);

    try {
      await api.patch(`/accounts/${account.id}`, payload);
      onSuccess();
      onClose();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to update entry");
    } finally {
      setLoading(false);
    }
  };

  const set = (key, value) =>
    setFormData((prev) => (typeof key === "object" ? { ...prev, ...key } : { ...prev, [key]: value }));

  const sections = buildEntrySections({
    mode: "edit",
    formData,
    set,
    entryType: account.entryType || "LOGIN",
    account,
    collections,
    requireTotpQr,
    customFields,
    setCustomFields,
    showPassword,
    setShowPassword,
  });
  const score = scoreBands(sections);

  return (
    <Popout
      open
      wide
      onClose={onClose}
      title={`Edit ${account.name}`}
      hint={entryTypeInfo(account.entryType).label}
      icon="ui.edit"
      head={<FormHead pct={score.pct} />}
      foot={<FormFoot missing={score.missing} />}
      onSubmit={handleSubmit}
      action="Save"
      actionLoading={loading}
      dismissable={!loading}
    >
      <div className="ok-stack">
        {error && <ErrorState text={error} />}
        <BandForm sections={sections} />
      </div>
    </Popout>
  );
}
