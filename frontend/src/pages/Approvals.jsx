import React, { useState, useEffect } from "react";
import api from "../lib/api";
import { format, formatDistanceToNow } from "date-fns";
import { refreshNavBadges } from "../lib/navBadges";
import { Btn, Confirm, Empty, ErrorState, Field, Head, IconBtn, Skeleton, Table, Tag, usePop } from "../components/kit";

/*
 * Approvals (Phase 10). Page app: one card, the pending queue, oldest first.
 * Approve is the one filled action per row; it's a single click (a queue
 * must clear fast and approving isn't destructive). Deny is irreversible
 * (a denied request can't be reopened; the requester must ask again), so it
 * goes through Confirm, which also collects the required reason. Errors
 * from the API (clearance / scope) are shown verbatim.
 */

const formatRequestType = (type) => {
  const map = {
    VIEW_90S: "Single view (90 s)",
    TEMP_24H: "Temporary (24 h)",
    ONGOING: "Indefinite",
  };
  return map[type] || type.replace(/_/g, " ");
};

function RequestedAt({ value }) {
  if (!value) return <span>–</span>;
  const d = new Date(value);
  return (
    <span data-tip={d.toISOString()}>
      {format(d, "MMM d, yyyy h:mm a")}
      <span className="ov-cell-sub">{formatDistanceToNow(d, { addSuffix: true })}</span>
    </span>
  );
}

export default function Approvals() {
  const pop = usePop();
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [actionLoading, setActionLoading] = useState(null);
  const [actionError, setActionError] = useState("");

  const [denyModal, setDenyModal] = useState(null); // { id, requesterName, accountName }
  const [denyReason, setDenyReason] = useState("");
  const [denyError, setDenyError] = useState("");

  const fetchRequests = async () => {
    setLoadError(false);
    try {
      const { data } = await api.get("/requests");
      setRequests(
        data
          .filter((r) => r.status === "PENDING")
          .sort((a, b) => new Date(a.submittedAt) - new Date(b.submittedAt)),
      );
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRequests();
  }, []);

  const handleApprove = async (req) => {
    setActionError("");
    setActionLoading(req.id);
    try {
      await api.patch(`/requests/${req.id}/approve`);
      await fetchRequests();
      refreshNavBadges();
      pop(`Approved for ${req.requester.name}`);
    } catch (e) {
      setActionError(e.response?.data?.error || "Failed to approve request");
      pop("Couldn't approve", { kind: "failed" });
    } finally {
      setActionLoading(null);
    }
  };

  const openDenyModal = (req) => {
    setDenyModal({ id: req.id, requesterName: req.requester.name, accountName: req.account.name });
    setDenyReason("");
    setDenyError("");
  };

  const confirmDeny = async () => {
    if (!denyReason.trim()) {
      setDenyError("A reason is required to deny access.");
      return;
    }
    setActionLoading(denyModal.id);
    try {
      await api.patch(`/requests/${denyModal.id}/deny`, { reason: denyReason.trim() });
      setDenyModal(null);
      await fetchRequests();
      refreshNavBadges();
      pop("Request denied");
    } catch (e) {
      setDenyError(e.response?.data?.error || "Failed to deny request");
    } finally {
      setActionLoading(null);
    }
  };

  const cols = [
    {
      key: "requester",
      label: "Requester",
      sortValue: (r) => r.requester.name,
      render: (r) => <span className="ov-cell-main">{r.requester.name}</span>,
    },
    { key: "account", label: "Entry", sortValue: (r) => r.account.name, render: (r) => r.account.name },
    {
      key: "submittedAt",
      label: "Requested",
      sortValue: (r) => new Date(r.submittedAt).getTime(),
      num: false,
      render: (r) => <RequestedAt value={r.submittedAt} />,
    },
    { key: "requestType", label: "Duration", render: (r) => formatRequestType(r.requestType) },
    {
      key: "reason",
      label: "Reason",
      sortable: false,
      render: (r) => (
        <div className="ov-cell-wrap">
          {r.reason}
          {(r.deviceName || r.location || r.internationalAccessRequested) && (
            <div className="ov-tags">
              {r.deviceName && <Tag icon="ui.phone-screen">{r.deviceName}</Tag>}
              {r.location && (
                <Tag icon="ui.place" tone="brand">
                  {r.location}
                </Tag>
              )}
              {r.internationalAccessRequested && (
                <Tag icon="ui.compass" tone="warning">
                  Global
                </Tag>
              )}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "actions",
      label: <span className="ok-sr">Actions</span>,
      sortable: false,
      num: true,
      render: (r) => (
        <span className="ov-row-actions">
          <IconBtn
            icon="ui.close"
            size="sm"
            label={`Deny ${r.requester.name}'s request`}
            tip="Deny"
            disabled={actionLoading === r.id}
            onClick={() => openDenyModal(r)}
          />
          <Btn kind="filled" size="sm" icon="status.check" loading={actionLoading === r.id} onClick={() => handleApprove(r)}>
            Approve
          </Btn>
        </span>
      ),
    },
  ];

  return (
    <div className="page ov-mpage">
      <div className="page-inner">
        {actionError && (
          <div className="ov-mpage-error" role="alert">
            <span>{actionError}</span>
            <IconBtn icon="ui.close" size="sm" label="Dismiss" onClick={() => setActionError("")} />
          </div>
        )}

        <section className="ok-card">
          <Head
            icon="object.approval"
            tone="brand"
            title="Pending"
            tools={requests.length ? <span className="ok-count-pill">{requests.length}</span> : null}
          />
          {loading ? (
            <Skeleton kind="row" n={4} />
          ) : loadError ? (
            <ErrorState text="Couldn't load requests." onRetry={fetchRequests} />
          ) : (
            <Table
              caption="Pending access requests"
              cols={cols}
              rows={requests}
              n={25}
              empty={<Empty icon="status.done" tone="success" text="No pending requests." />}
            />
          )}
        </section>
      </div>

      <Confirm
        open={!!denyModal}
        verb="Deny"
        object={denyModal ? `${denyModal.requesterName} → ${denyModal.accountName}` : ""}
        text="A denied request can't be reopened; they'd have to request again."
        keepLabel="Cancel"
        icon="ui.close"
        busy={!!denyModal && actionLoading === denyModal.id}
        actionDisabled={!denyReason.trim()}
        onCancel={() => setDenyModal(null)}
        onConfirm={confirmDeny}
      >
        <Field
          label="Reason"
          type="textarea"
          required
          rows={3}
          value={denyReason}
          error={denyError || undefined}
          onChange={(e) => {
            setDenyReason(e.target.value);
            setDenyError("");
          }}
        />
      </Confirm>
    </div>
  );
}
