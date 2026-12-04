import React, { useState } from "react";
import { QrCode } from "lucide-react";
import api from "../lib/api";
import { Btn, Popout } from "./kit";

// ADMIN-only: view the raw authenticator QR code image that was uploaded
// for this account (e.g. to re-provision a new device). Everyone else
// only ever sees the generated OTP (RevealOtp) — never the underlying
// QR/secret itself.
export default function AdminQrModal({ accountId }) {
  const [open, setOpen] = useState(false);
  const [qrCodeBase64, setQrCodeBase64] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleOpen = async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await api.post(`/accounts/${accountId}/reveal-qr`);
      setQrCodeBase64(data.qrCodeBase64);
      setOpen(true);
    } catch (err) {
      setError(err.response?.data?.error || "Failed to load QR code");
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    setOpen(false);
    setQrCodeBase64(null);
  };

  return (
    <>
      <Btn kind="outlined" size="sm" icon={QrCode} onClick={handleOpen} loading={loading}>
        Authenticator QR
      </Btn>
      {error && <span className="ov-inline-error" role="alert">{error}</span>}

      <Popout
        open={open && !!qrCodeBase64}
        onClose={handleClose}
        title="Authenticator QR code"
        hint="Admin only"
        icon={QrCode}
        closeOnly
        className="ov-qr-pop"
      >
        <div
          className="vault-protected ov-qr-wrap"
          onCopy={(e) => e.preventDefault()}
          onContextMenu={(e) => e.preventDefault()}
        >
          {qrCodeBase64 && (
            <img
              src={qrCodeBase64.startsWith("data:") ? qrCodeBase64 : `data:image/png;base64,${qrCodeBase64}`}
              alt="TOTP QR Code"
              className="ov-qr-img"
              style={{ userSelect: "none", WebkitUserSelect: "none" }}
              draggable={false}
            />
          )}
        </div>
        <p className="ov-muted-note">Scan to re-provision a new device. Do not screenshot.</p>
      </Popout>
    </>
  );
}
