import React, { useState } from "react";
import api from "../lib/api";
import QrUploadList from "./QrUploadList";
import { Btn, ErrorState, Icon, Popout } from "./kit";

const TEMPLATE_CSV = `name,username,platformType,password,isGoogleSSO,refreshCycle,notes,collection
Slack Workspace,ops@example.com,THIRD_PARTY,Str0ng!Passw0rd#1,false,FOUR_MONTHS,Shared team workspace,
Stripe,billing@example.com,THIRD_PARTY,An0ther$ecurePass2,false,MONTHLY,,Billing
Google Workspace Admin,admin@example.com,GOOGLE_WORKSPACE,,false,SIX_MONTHS,QR code to be uploaded after import,
`;

function downloadTemplate() {
  const blob = new Blob([TEMPLATE_CSV], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "vault-entries-template.csv";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function BulkImportModal({ isOpen, onClose, onSuccess }) {
  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  if (!isOpen) return null;

  const reset = () => {
    setFile(null);
    setError("");
    setResult(null);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!file) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const { data } = await api.post("/accounts/bulk-import", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setResult(data);
      if (data.created > 0) onSuccess();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to import CSV.");
    } finally {
      setLoading(false);
    }
  };

  const failedRows = result?.results?.filter((r) => r.status === "error") || [];
  const qrPendingRows = result?.results?.filter((r) => r.status === "created" && r.qrPending) || [];

  const resultProps = result
    ? { closeOnly: true, secondary: "Import another file", secondaryIcon: "ui.upload", onSecondary: reset }
    : { onSubmit: handleSubmit, action: "Import", actionIcon: "ui.upload", actionLoading: loading, actionDisabled: !file };

  return (
    <Popout
      open
      onClose={handleClose}
      title="Bulk import vault entries"
      hint="CSV, up to 500 rows"
      icon="ui.upload"
      dismissable={!loading}
      {...resultProps}
    >
      <div className="ok-stack">
        <div className="ov-note tone-brand">
          <p>
            Upload a CSV of vault entries. Google Workspace rows are
            imported without a TOTP QR code; you can attach those right
            here once the import finishes. A <b>collection</b> name that
            doesn't exist yet is created automatically.
          </p>
          <Btn kind="text" size="sm" icon="ui.download" onClick={downloadTemplate}>
            Download CSV template
          </Btn>
        </div>

        {error && <ErrorState text={error} />}

        {!result && (
          <div className="ok-field">
            <label htmlFor="bulk-import-file">
              <Icon name="field.f-file" size={14} />
              CSV file
            </label>
            <input
              id="bulk-import-file"
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="ov-file"
            />
          </div>
        )}

        {result && (
          <>
            <div className="ov-note tone-success">
              <p className="ov-note-h">
                <Icon name="status.done" size={16} />
                {result.created} of {result.results.length} row
                {result.results.length === 1 ? "" : "s"} imported.
              </p>
            </div>

            {qrPendingRows.length > 0 && (
              <div className="ov-note tone-warning">
                <p className="ov-note-h">
                  {qrPendingRows.length} Google Workspace{" "}
                  {qrPendingRows.length === 1 ? "entry needs" : "entries need"} a QR code.
                </p>
                <p>
                  Attach them below; no need to open Edit for each one. If you close this
                  without finishing, they still show under <b>QR codes pending</b> in the
                  Vault catalog.
                </p>
                <QrUploadList
                  accounts={qrPendingRows.map((r) => ({ id: r.id, name: r.name }))}
                  onSaved={onSuccess}
                />
              </div>
            )}

            {failedRows.length > 0 && (
              <div className="ov-note tone-error">
                <p className="ov-note-h">
                  <Icon name="status.broken" size={16} />
                  {failedRows.length} row{failedRows.length === 1 ? "" : "s"} failed
                </p>
                <ul className="ov-note-list">
                  {failedRows.map((r) => (
                    <li key={r.row}>
                      Row {r.row} ({r.name}): {r.error}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </Popout>
  );
}
