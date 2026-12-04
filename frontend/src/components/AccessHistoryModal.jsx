import React, { useState, useEffect } from "react";
import api from "../lib/api";
import { format } from "date-fns";
import { Empty, ErrorState, Popout, Skeleton, Tag } from "./kit";

const formatAction = (action) => {
  if (!action) return "-";
  return action
    .split("_")
    .map((word) => word.charAt(0) + word.slice(1).toLowerCase())
    .join(" ");
};

// The entry's last 50 audit rows (same call as before Phase 8). Used inline
// by the Vault Workspace's Activity tab and inside the pop-out below.
export function AccessHistoryList({ accountId, active = true }) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (active && accountId) {
      setLoading(true);
      setFailed(false);
      api.get(`/audit?accountId=${accountId}&limit=50`)
        .then(({ data }) => setLogs(data))
        .catch(err => {
          console.error("Failed to load history", err);
          setFailed(true);
        })
        .finally(() => setLoading(false));
    }
  }, [active, accountId]);

  if (loading) return <Skeleton kind="row" n={4} />;
  if (failed) return <ErrorState text="Couldn’t load the access history." />;
  if (logs.length === 0) return <Empty icon="ui.history" text="No access history for this entry yet." />;

  return (
    <ul className="ov-history">
      {logs.map((log) => (
        <li key={log.id}>
          <div className="ok-grow">
            <span className="who">{log.user?.name || log.actorEmail || "System"}</span>
            <Tag className="ov-mono">{formatAction(log.action)}</Tag>
          </div>
          <div className="when">
            <div data-tip={new Date(log.timestamp).toLocaleString()}>
              {format(new Date(log.timestamp), "MMM d, yyyy h:mm a")}
            </div>
            <div className="ov-mono">{log.ipAddress || "Unknown IP"}</div>
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function AccessHistoryModal({ isOpen, onClose, accountId, accountName }) {
  return (
    <Popout open={isOpen} onClose={onClose} title="Access history" hint={accountName} icon="ui.history" closeOnly>
      <AccessHistoryList accountId={accountId} active={isOpen} />
    </Popout>
  );
}
