import React from "react";
import QrUploadList from "./QrUploadList";
import { Empty, Icon, Popout } from "./kit";

// Persistent counterpart to BulkImportModal's inline QR follow-up — for
// accounts that were left pending (modal closed early, or the QR wasn't
// on hand yet at import time). Pending here is derived structurally
// (GOOGLE_WORKSPACE, not SSO, no totpQrBase64), not from the notes-text
// marker, so it also catches accounts created individually while the
// REQUIRE_TOTP_QR policy was toggled off.
export default function QrPendingModal({ isOpen, onClose, accounts, onSuccess }) {
  return (
    <Popout open={isOpen} onClose={onClose} title="QR codes pending" icon="ui.screenshot" tone="warning" closeOnly>
      {accounts.length === 0 ? (
        <Empty icon="status.done" tone="success" text="Nothing pending: every Google Workspace entry has a QR code." />
      ) : (
        <div className="ov-note tone-warning">
          <p className="ov-note-h">
            <Icon name="status.attention" size={16} />
            {accounts.length} Google Workspace{" "}
            {accounts.length === 1 ? "entry is" : "entries are"} missing a TOTP QR code.
          </p>
          <QrUploadList accounts={accounts} onSaved={onSuccess} />
        </div>
      )}
    </Popout>
  );
}
