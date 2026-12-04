import React, { useState } from "react";
import api from "../lib/api";
import { Check, ErrorState, Field, Popout } from "./kit";
import { formatPlatformType } from "../pages/vault/vaultUtils";

export default function RequestModal({ isOpen, onClose, account, onSuccess, prefill }) {
  const [requestType, setRequestType] = useState("VIEW_90S");
  const [reason, setReason] = useState("");
  const [deviceName, setDeviceName] = useState("");
  const [location, setLocation] = useState("");
  const [internationalAccessRequested, setInternationalAccessRequested] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  React.useEffect(() => {
    if (isOpen) {
      setRequestType(prefill?.requestType || "VIEW_90S");
      setReason(prefill?.reason || "");
      setDeviceName(prefill?.deviceName || "");
      setLocation(prefill?.location || "");
      setInternationalAccessRequested(prefill?.internationalAccessRequested || false);
      setError("");
    }
  }, [isOpen, prefill]);

  if (!isOpen || !account) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      await api.post("/requests", {
        accountId: account.id,
        requestType,
        reason,
        deviceName,
        location,
        internationalAccessRequested
      });
      onSuccess();
      onClose();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to submit request");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Popout
      open
      onClose={onClose}
      title="Request access"
      hint={`${account.name} · ${formatPlatformType(account.platformType)}`}
      icon="ui.key"
      onSubmit={handleSubmit}
      action="Submit request"
      actionIcon="ui.send"
      actionLoading={loading}
      dismissable={!loading}
    >
      <div className="ok-stack">
        {error && <ErrorState text={error} />}

        <Field
          label="Access duration"
          type="select"
          icon="ui.timer"
          value={requestType}
          onChange={(e) => setRequestType(e.target.value)}
          options={[
            { value: "VIEW_90S", label: "Single view (90 seconds)" },
            { value: "TEMP_24H", label: "Temporary (24 hours)" },
            { value: "ONGOING", label: "Ongoing assignment" },
          ]}
        />
        <Field
          label="Business justification"
          type="textarea"
          icon="ui.comment"
          required
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Why do you need access to this credential?"
        />
        <Field
          label="Device name"
          icon="ui.phone-screen"
          required
          value={deviceName}
          onChange={(e) => setDeviceName(e.target.value)}
          placeholder="e.g. MacBook Pro, iPhone 14"
        />
        <Field
          label="Location"
          icon="ui.place"
          required
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          placeholder="e.g. New York, NY"
        />
        <Check
          label="Requires international access"
          checked={internationalAccessRequested}
          onChange={setInternationalAccessRequested}
        />
      </div>
    </Popout>
  );
}
