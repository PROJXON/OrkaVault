import React, { useState, useEffect } from "react";
import api from "../lib/api";
import { useAuth } from "../lib/authContext";
import { customFieldsPayload } from "./CustomFieldsEditor";
import { buildEntrySections } from "./EntryFormSections";
import { BandForm, ErrorState, FormFoot, FormHead, Icon, Popout, scoreBands } from "./kit";

// Add a vault entry (Phase 8 §5): kit Popout wide + live BandForm. The
// payload and the create call are unchanged from the pre-V2 modal; there is
// no "Save draft" (Accounts have no draft state; adding one is a schema
// change, noted as a follow-up in the Phase 8 buildlog).
const EMPTY = {
  entryType: "LOGIN",
  name: "",
  username: "",
  platformType: "THIRD_PARTY",
  password: "",
  notes: "",
  collectionId: "",
  refreshCycle: "FOUR_MONTHS",
  totpQrBase64: "",
  isGoogleSSO: false,
  requiredClearance: "",
};

export default function AddEntryModal({ isOpen, onClose, onSuccess, collections }) {
  const { user } = useAuth();
  const [formData, setFormData] = useState(EMPTY);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [requireTotpQr, setRequireTotpQr] = useState(true);
  const [customFields, setCustomFields] = useState([]);

  useEffect(() => {
    if (isOpen) {
      setFormData(EMPTY);
      setError("");
      setShowPassword(false);
      setCustomFields([]);
      api
        .get("/policies")
        .then(({ data }) => {
          const policy = data.find((p) => p.name === "REQUIRE_TOTP_QR");
          setRequireTotpQr(!policy || policy.value !== "false");
        })
        .catch(() => setRequireTotpQr(true));
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const isAdmin = user?.role === "ADMIN";
  const isNoteEntry = formData.entryType === "SECURE_NOTE";

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isNoteEntry && requireTotpQr && formData.platformType === "GOOGLE_WORKSPACE" && !formData.totpQrBase64) {
      setError("An Authenticator QR Code is required for Google Workspace accounts.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      // The server drops login-only fields for notes too; this just keeps the payload clean.
      const payload = isNoteEntry
        ? { ...formData, username: "", isGoogleSSO: false, totpQrBase64: "", refreshCycle: "MANUAL" }
        : formData;
      await api.post("/accounts", { ...payload, customFields: customFieldsPayload(customFields) });
      onSuccess();
      onClose();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to submit entry");
    } finally {
      setLoading(false);
    }
  };

  const set = (key, value) =>
    setFormData((prev) => (typeof key === "object" ? { ...prev, ...key } : { ...prev, [key]: value }));

  const sections = buildEntrySections({
    mode: "add",
    formData,
    set,
    entryType: formData.entryType,
    onTypeChange: (type) => {
      set({ entryType: type, password: "" });
      setShowPassword(false);
    },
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
      title="Add vault entry"
      hint={isAdmin ? "Goes live as soon as you add it" : "Goes to the QA queue for admin review"}
      icon="ui.add"
      head={<FormHead pct={score.pct} />}
      foot={<FormFoot missing={score.missing} />}
      onSubmit={handleSubmit}
      action={isAdmin ? "Add to vault" : "Submit to QA"}
      actionIcon={isAdmin ? "ui.add" : "ui.send"}
      actionLoading={loading}
      dismissable={!loading}
    >
      <div className="ok-stack">
        {!isAdmin && (
          <div className="ov-note tone-brand">
            <p className="ov-note-h">
              <Icon name="ui.info" size={16} />
              New entries are submitted to the QA queue for admin review before becoming active.
            </p>
          </div>
        )}
        {error && <ErrorState text={error} />}
        <BandForm sections={sections} />
      </div>
    </Popout>
  );
}
