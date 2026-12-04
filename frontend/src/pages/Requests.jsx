import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import api from "../lib/api";
import { format, formatDistanceToNow } from "date-fns";
import { Empty, ErrorState, Head, Skeleton, Status, Table } from "../components/kit";

/*
 * My requests (Phase 11). Page app like the Manage pages: no page header,
 * two cards. "Current" = waiting for approval or approved with access still
 * open; "Past" = denied, or approved and the access has ended. Home's "Show
 * all" lands here. A row with an entry the user can still see opens it in
 * the Vault.
 */

const formatRequestType = (type) => {
  const map = {
    VIEW_90S: "Single view (90 s)",
    TEMP_24H: "Temporary (24 h)",
    ONGOING: "Indefinite",
  };
  return map[type] || type.replace(/_/g, " ");
};

// grantExpiresAt is set the moment a request is approved (a 24 h "must view
// by" deadline) and then replaced with the real access window on first
// reveal; see backend/src/services/accessRequests.ts + routes/accounts.ts.
const getGrantExpirationInfo = (grantExpiresAt) => {
  if (!grantExpiresAt) return null;
  const msRemaining = new Date(grantExpiresAt).getTime() - Date.now();
  if (msRemaining <= 0) return { expired: true, text: "Expired" };
  const totalSecs = Math.floor(msRemaining / 1000);
  const hours = Math.floor(totalSecs / 3600);
  const minutes = Math.floor((totalSecs % 3600) / 60);
  const seconds = totalSecs % 60;
  // Seconds always shown: the page re-renders every second (tick below) so
  // the countdown visibly moves.
  let text;
  if (hours > 0) text = `${hours}h ${minutes}m ${seconds}s left`;
  else if (minutes > 0) text = `${minutes}m ${seconds}s left`;
  else text = `${seconds}s left`;
  return { expired: false, text };
};

function Submitted({ value }) {
  const d = new Date(value);
  return (
    <span data-tip={d.toISOString()}>
      {format(d, "MMM d, yyyy h:mm a")}
      <span className="ov-cell-sub">{formatDistanceToNow(d, { addSuffix: true })}</span>
    </span>
  );
}

export default function Requests() {
  const navigate = useNavigate();
  const [requests, setRequests] = useState([]);
  const [accountsById, setAccountsById] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const [{ data: reqs }, { data: accounts }] = await Promise.all([
        api.get("/requests?type=my"),
        api.get("/accounts"),
      ]);
      setRequests(reqs);
      setAccountsById(Object.fromEntries(accounts.map((a) => [a.id, a])));
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Re-render every second so the time-left countdown ticks.
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const accessOpen = (req) => {
    if (req.status !== "APPROVED") return false;
    const acct = accountsById[req.account.id];
    if (!acct?.hasGrant) return false;
    if (!acct.grantExpiresAt) return true;
    return !getGrantExpirationInfo(acct.grantExpiresAt)?.expired;
  };

  const timeLeft = (req) => {
    const acct = accountsById[req.account.id];
    if (req.status !== "APPROVED") return "–";
    if (!acct?.hasGrant) return "Ended";
    if (!acct.grantExpiresAt) return "Ongoing";
    const info = getGrantExpirationInfo(acct.grantExpiresAt);
    if (!info || info.expired) return "Ended";
    return acct.grantFirstRevealedAt ? info.text : `View within ${info.text}`;
  };

  const statusOf = (req) => {
    if (req.status === "PENDING") return <Status kind="progress" label="Pending" />;
    if (req.status === "DENIED") return <Status kind="broken" label="Denied" />;
    if (accessOpen(req)) return <Status kind="done" label="Approved" />;
    return <Status kind="todo" label="Ended" />;
  };

  const sortedNewest = [...requests].sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
  const current = sortedNewest.filter((r) => r.status === "PENDING" || accessOpen(r));
  const past = sortedNewest.filter((r) => !(r.status === "PENDING" || accessOpen(r)));

  const baseCols = [
    {
      key: "account",
      label: "Entry",
      sortValue: (r) => r.account.name,
      render: (r) => <span className="ov-cell-main">{r.account.name}</span>,
    },
    { key: "status", label: "Status", sortValue: (r) => r.status, render: statusOf },
    { key: "requestType", label: "Duration", render: (r) => formatRequestType(r.requestType) },
    {
      key: "reason",
      label: "Reason",
      sortable: false,
      render: (r) => <span className="ov-cell-wrap">{r.reason}</span>,
    },
    {
      key: "submittedAt",
      label: "Submitted",
      sortValue: (r) => new Date(r.submittedAt).getTime(),
      render: (r) => <Submitted value={r.submittedAt} />,
    },
  ];
  const currentCols = [
    ...baseCols,
    { key: "left", label: "Time left", sortable: false, num: true, render: timeLeft },
  ];
  const pastCols = baseCols;

  const open = (r) => {
    if (accountsById[r.account.id]) navigate(`/vault?select=${r.account.id}`);
  };

  const body = (rows, cols, caption, empty) =>
    loading ? (
      <Skeleton kind="row" n={3} />
    ) : loadError ? (
      <ErrorState text="Couldn't load your requests." onRetry={load} />
    ) : (
      <Table caption={caption} cols={cols} rows={rows} n={25} onRowClick={open} empty={empty} />
    );

  return (
    <div className="page ov-mpage">
      <div className="page-inner">
        <section className="ok-card">
          <Head
            icon="status.progress"
            tone="brand"
            title="Current"
            tools={!loading && current.length ? <span className="ok-count-pill">{current.length}</span> : null}
          />
          {body(
            current,
            currentCols,
            "Current access requests",
            <Empty
              icon="ui.key"
              text="Nothing pending or open."
              action={{ label: "Find an entry", icon: "ui.search", onClick: () => navigate("/vault") }}
            />,
          )}
        </section>

        <section className="ok-card">
          <Head icon="ui.history" title="Past" />
          {body(past, pastCols, "Past access requests", <Empty icon="ui.history" text="No past requests." />)}
        </section>
      </div>
    </div>
  );
}
