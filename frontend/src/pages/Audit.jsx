import React, { useState, useEffect, useMemo } from "react";
import api from "../lib/api";
import { format } from "date-fns";
import { Empty, ErrorState, Field, FilterBar, Head, Skeleton, Table, Tag } from "../components/kit";

/*
 * Audit (Phase 10, ADMIN). Page app: one filter bar (actor + action pills ·
 * category chips with counts · date segment), then the log table. The
 * action → category map comes from the server's catalog
 * (GET /api/docs/rest-api, ADMIN, the same config/auditActions.ts the REST
 * API page shows), so a new action lands in the right chip with no frontend
 * change. If that call fails the chips are left out; the table still works.
 */

// Phase 4c: the user/account FK is nulled when either is deleted, so fall
// back to the snapshots stamped at write time.
const actorLabel = (log) => log.user?.name || log.actorEmail || log.metadata?.attemptedEmail || "System";
const accountLabel = (log) => log.account?.name || log.accountName || "–";

const formatAction = (action) => {
  if (!action) return "–";
  return action
    .split("_")
    .map((word) => word.charAt(0) + word.slice(1).toLowerCase())
    .join(" ");
};

const CATEGORY_ICON = {
  Authentication: "ui.login",
  Users: "object.people",
  Credentials: "ui.key",
  Access: "object.approval",
  "Policies & content": "object.policy",
  "Organization settings": "ui.settings",
  "API keys": "object.connector",
  "External API": "object.webhook",
  "Workspace monitoring": "ui.bell-ring",
  System: "object.automation",
};

const DAY = 24 * 60 * 60 * 1000;
const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

export default function Audit() {
  const [logs, setLogs] = useState([]);
  const [catalog, setCatalog] = useState(null); // { [action]: category }
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [filterAction, setFilterAction] = useState("");
  const [filterUser, setFilterUser] = useState("");
  const [categories, setCategories] = useState([]);
  const [range, setRange] = useState("all");

  const fetchLogs = async () => {
    setLoadError(false);
    setLoading(true);
    try {
      const { data } = await api.get("/audit?limit=200");
      setLogs(data);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLogs();
    api
      .get("/docs/rest-api")
      .then(({ data }) => {
        const map = {};
        for (const g of data.actions || []) for (const a of g.actions) map[a.action] = g.category;
        setCatalog(map);
      })
      .catch(() => setCatalog(null));
  }, []);

  const categoryOf = (log) => catalog?.[log.action] || "Other";

  const uniqueActions = useMemo(() => [...new Set(logs.map((l) => l.action).filter(Boolean))].sort(), [logs]);
  const uniqueUsers = useMemo(() => [...new Set(logs.map(actorLabel).filter(Boolean))].sort(), [logs]);

  const inRange = (log) => {
    if (range === "all") return true;
    const t = new Date(log.timestamp).getTime();
    if (range === "today") return t >= startOfToday();
    if (range === "7d") return t >= Date.now() - 7 * DAY;
    return t >= Date.now() - 30 * DAY;
  };

  // Chip counts reflect the other filters, so a chip never promises rows
  // the table won't show.
  const baseLogs = useMemo(
    () =>
      logs.filter(
        (log) => (!filterAction || log.action === filterAction) && (!filterUser || actorLabel(log) === filterUser) && inRange(log),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [logs, filterAction, filterUser, range],
  );
  const filteredLogs = categories.length ? baseLogs.filter((l) => categories.includes(categoryOf(l))) : baseLogs;

  const chipItems = useMemo(() => {
    if (!catalog) return [];
    const counts = {};
    for (const l of baseLogs) counts[categoryOf(l)] = (counts[categoryOf(l)] || 0) + 1;
    const names = [...new Set([...Object.values(catalog), ...Object.keys(counts)])];
    return names
      .filter((c) => counts[c] || categories.includes(c))
      .map((c) => ({ value: c, label: c, icon: CATEGORY_ICON[c] || "ui.tags", n: counts[c] || 0 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, baseLogs, categories]);

  const anyFilter = filterAction || filterUser || categories.length || range !== "all";
  const clearAll = () => {
    setFilterAction("");
    setFilterUser("");
    setCategories([]);
    setRange("all");
  };

  const cols = [
    {
      key: "timestamp",
      label: "When",
      sortValue: (l) => new Date(l.timestamp).getTime(),
      render: (l) => <span data-tip={new Date(l.timestamp).toLocaleString()}>{format(new Date(l.timestamp), "MMM d, yyyy, h:mm a")}</span>,
    },
    {
      key: "action",
      label: "Action",
      render: (l) => (
        <Tag icon={catalog ? CATEGORY_ICON[categoryOf(l)] || "ui.tags" : undefined} className="ov-mono">
          {formatAction(l.action)}
        </Tag>
      ),
    },
    { key: "actor", label: "Actor", sortValue: actorLabel, render: (l) => <span className="ov-cell-main">{actorLabel(l)}</span> },
    { key: "department", label: "Department", sortValue: (l) => l.user?.department, render: (l) => l.user?.department || <span className="ov-sub">–</span> },
    { key: "account", label: "Entry", sortValue: accountLabel, render: accountLabel },
    { key: "ipAddress", label: "IP address", render: (l) => <span className="ov-mono">{l.ipAddress || "–"}</span> },
  ];

  return (
    <div className="page ov-mpage">
      <div className="page-inner">
        <FilterBar
          pills={
            <>
              <Field
                type="select"
                aria-label="Actor"
                placeholder="All actors"
                options={uniqueUsers}
                value={filterUser}
                onChange={(e) => setFilterUser(e.target.value)}
              />
              <Field
                type="select"
                aria-label="Action"
                placeholder="All actions"
                options={uniqueActions.map((a) => ({ value: a, label: formatAction(a) }))}
                value={filterAction}
                onChange={(e) => setFilterAction(e.target.value)}
              />
            </>
          }
          chips={{
            items: chipItems,
            selected: categories,
            onToggle: (c) => setCategories((s) => (s.includes(c) ? s.filter((x) => x !== c) : [...s, c])),
          }}
          seg={{
            label: "Date range",
            value: range,
            onChange: setRange,
            items: [
              { value: "today", label: "Today" },
              { value: "7d", label: "7 days" },
              { value: "30d", label: "30 days" },
              { value: "all", label: "All" },
            ],
          }}
        />

        <section className="ok-card">
          <Head icon="ui.history" tone="brand" title="Audit log" tools={<span className="ov-sub ok-num">{filteredLogs.length}</span>} />
          {loading ? (
            <Skeleton kind="row" n={8} />
          ) : loadError ? (
            <ErrorState text="Couldn't load the audit log." onRetry={fetchLogs} />
          ) : (
            <Table
              caption="Audit log, newest first"
              cols={cols}
              rows={filteredLogs}
              n={50}
              empty={
                <Empty
                  icon={anyFilter ? "ui.filter" : "ui.history"}
                  text={anyFilter ? "No events match these filters." : "No events recorded yet."}
                  action={anyFilter ? { label: "Clear filters", icon: "ui.close", onClick: clearAll } : undefined}
                />
              }
            />
          )}
        </section>
      </div>
    </div>
  );
}
