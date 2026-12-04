import React, { useState, useEffect, useMemo } from "react";
import api from "../lib/api";
import { format } from "date-fns";
import {
  Btn,
  ChipIcon,
  Empty,
  ErrorState,
  Field,
  FilterBar,
  Head,
  Icon,
  IconBtn,
  SearchBox,
  Skeleton,
  Status,
  Table,
  TabPanel,
  Tabs,
  Tag,
  usePop,
} from "../components/kit";
import { refreshNavBadges } from "../lib/navBadges";

/*
 * Workspace activity (Phase 10, ADMIN). Tabs with icons: Events, Connected
 * apps, Devices, Recovery. Each tab has its own filter bar and card. Same
 * calls as before (Connected apps still syncs every account on load). Per-row
 * Refresh is an icon button with data-tip. The "likely device" on a login is
 * the backend's guess (inferLikelyDevice: the closest device sync time), so
 * it stays labelled as inferred with its time gap (UX §10 trust).
 */

const formatEventType = (eventType) => {
  if (!eventType) return "–";
  return eventType
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
};

// Google doesn't always supply a human-readable app_name for a grant (e.g.
// unverified/internal OAuth clients); the backend then falls back to the raw
// client_id ("123-abc.apps.googleusercontent.com"). Show it labelled and short.
const isRawClientId = (appName) => !!appName && /\.apps\.googleusercontent\.com$/.test(appName);
const formatAppName = (appName) => {
  if (!appName) return null;
  if (!isRawClientId(appName)) return appName;
  const idPart = appName.split(".")[0];
  const shortId = idPart.length > 12 ? `${idPart.slice(0, 12)}…` : idPart;
  return `Unverified app (${shortId})`;
};

// deviceType values from the Cloud Identity Devices API (WorkspaceDevice, a
// per-user inventory synced separately from the Activity Log). Google's
// Reports API login events have no per-event device field at all.
const DEVICE_TYPE_LABELS = {
  WINDOWS: "Windows",
  MAC_OS: "Mac",
  LINUX: "Linux",
  CHROME_OS: "Chrome OS",
  ANDROID: "Android",
  IOS: "iOS",
  GOOGLE_SYNC: "Google Sync",
  DEVICE_TYPE_UNSPECIFIED: "Unknown",
};
const formatDeviceType = (deviceType) => (deviceType ? DEVICE_TYPE_LABELS[deviceType] || deviceType : "–");

const MANAGEMENT_STATE = {
  APPROVED: ["Approved", "success"],
  BLOCKED: ["Blocked", "error"],
  PENDING: ["Pending approval", "warning"],
  UNPROVISIONED: ["Unprovisioned", "neutral"],
  WIPING: ["Wiping", "warning"],
  WIPED: ["Wiped", "neutral"],
};

// regionCode/subdivisionCode come from Google's networkInfo: approximate
// (IP-derived), only present when Google resolves it for that event.
const formatLocation = (regionCode, subdivisionCode) => {
  if (!regionCode) return null;
  return subdivisionCode ? `${subdivisionCode}, ${regionCode}` : regionCode;
};

const formatGap = (gapMs) => {
  const mins = Math.round(gapMs / 60000);
  if (mins < 1) return "under a minute";
  if (mins < 60) return `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
};

const INFERRED_TIP =
  "Best-effort guess: the closest Endpoint Verification sync time for this user's devices. Not confirmed by Google. Logins only, since token grants often come from a third-party app's own server.";

function InferredDevice({ device }) {
  if (!device) return <span className="ov-sub">–</span>;
  const parts = [formatDeviceType(device.deviceType)];
  if (device.model) parts.push(device.model);
  if (device.osVersion) parts.push(device.osVersion);
  return (
    <span data-tip={INFERRED_TIP}>
      {parts.join(" · ")}
      <span className="ov-cell-sub">Inferred, ±{formatGap(device.gapMs)}</span>
    </span>
  );
}

const fmt = (d) => format(new Date(d), "MMM d, yyyy, h:mm a");

/* ── Events ───────────────────────────────────────────────────────────── */

function ActivityLogTab() {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [filterEventType, setFilterEventType] = useState("");
  const [filterUser, setFilterUser] = useState("");
  const [filterFlagged, setFilterFlagged] = useState("");
  // Phase 9: flagged events nobody has acknowledged yet (all of them, not
  // just the 200 loaded below: they decide the admin's weekly loop step).
  const [openCount, setOpenCount] = useState(0);
  const [acking, setAcking] = useState(null); // event id, or "all"
  const pop = usePop();

  const fetchEvents = async () => {
    setLoadError(false);
    try {
      const [{ data }, open] = await Promise.all([
        api.get("/workspace-activity?limit=200"),
        api.get("/workspace-activity?flagged=true&reviewed=false&limit=500"),
      ]);
      setEvents(data);
      setOpenCount(open.data.length);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchEvents();
  }, []);

  const handleRefresh = () => {
    if (refreshing) return;
    setRefreshing(true);
    fetchEvents();
  };

  const acknowledge = async (event) => {
    setAcking(event.id);
    try {
      const { data } = await api.post(`/workspace-activity/${event.id}/acknowledge`);
      setEvents((list) => list.map((e) => (e.id === event.id ? { ...e, reviewedAt: data.reviewedAt } : e)));
      if (!event.reviewedAt) setOpenCount((n) => Math.max(0, n - 1));
      pop("Acknowledged");
      refreshNavBadges(); // the sidebar's weekly ring re-checks
    } catch (err) {
      pop(err.response?.data?.error || "Couldn't acknowledge the alert", { kind: "failed" });
    } finally {
      setAcking(null);
    }
  };

  // Not destructive (nothing is deleted; the audit log records who did it),
  // so no Confirm (R11: confirms are for destructive actions only).
  const acknowledgeAll = async () => {
    setAcking("all");
    try {
      const { data } = await api.post("/workspace-activity/acknowledge-all");
      pop(`Acknowledged ${data.acknowledged}`);
      refreshNavBadges();
      await fetchEvents();
    } catch (err) {
      pop(err.response?.data?.error || "Couldn't acknowledge the alerts", { kind: "failed" });
    } finally {
      setAcking(null);
    }
  };

  const uniqueEventTypes = useMemo(() => [...new Set(events.map((e) => e.eventType).filter(Boolean))].sort(), [events]);
  const uniqueUsers = useMemo(() => [...new Set(events.map((e) => e.userEmail).filter(Boolean))].sort(), [events]);

  const filteredEvents = useMemo(
    () =>
      events.filter((e) => {
        if (filterEventType && e.eventType !== filterEventType) return false;
        if (filterUser && e.userEmail !== filterUser) return false;
        if (filterFlagged === "open") return e.flagged && !e.reviewedAt;
        if (filterFlagged) return String(!!e.flagged) === filterFlagged;
        return true;
      }),
    [events, filterEventType, filterUser, filterFlagged],
  );

  const anyFilter = filterEventType || filterUser || filterFlagged;
  const clear = () => {
    setFilterEventType("");
    setFilterUser("");
    setFilterFlagged("");
  };

  const cols = [
    {
      key: "occurredAt",
      label: "When",
      sortValue: (e) => new Date(e.occurredAt).getTime(),
      render: (e) => <span data-tip={new Date(e.occurredAt).toLocaleString()}>{fmt(e.occurredAt)}</span>,
    },
    {
      key: "eventType",
      label: "Event",
      render: (e) => {
        const app = formatAppName(e.appName);
        return (
          <span>
            <Tag icon={e.flagged ? "ui.flag" : undefined} tone={e.flagged ? "warning" : "neutral"}>
              {formatEventType(e.eventType)}
            </Tag>
            {app && (
              <span className="ov-cell-sub" data-tip={isRawClientId(e.appName) ? e.appName : undefined}>
                {app}
              </span>
            )}
          </span>
        );
      },
    },
    {
      key: "userEmail",
      label: "User",
      render: (e) => {
        const where = [formatLocation(e.regionCode, e.subdivisionCode), e.ipAddress].filter(Boolean).join(" · ");
        return (
          <span>
            <span className="ov-cell-main">{e.userEmail}</span>
            {where && <span className="ov-cell-sub ov-mono">{where}</span>}
          </span>
        );
      },
    },
    {
      key: "inferredDevice",
      label: "Likely device",
      sortable: false,
      render: (e) => <InferredDevice device={e.inferredDevice} />,
    },
    {
      key: "review",
      label: "Review",
      sortable: false,
      num: true,
      render: (e) =>
        !e.flagged ? null : e.reviewedAt ? (
          <Status kind="done" label={`Acknowledged ${format(new Date(e.reviewedAt), "MMM d, h:mm a")}`} iconOnly />
        ) : (
          <Btn size="sm" kind="tonal" icon="status.check" loading={acking === e.id} onClick={() => acknowledge(e)}>
            Acknowledge
          </Btn>
        ),
    },
  ];

  return (
    <>
      <FilterBar
        pills={
          <>
            <Field
              type="select"
              aria-label="Event type"
              placeholder="All event types"
              options={uniqueEventTypes.map((t) => ({ value: t, label: formatEventType(t) }))}
              value={filterEventType}
              onChange={(e) => setFilterEventType(e.target.value)}
            />
            <Field
              type="select"
              aria-label="User"
              placeholder="All users"
              options={uniqueUsers}
              value={filterUser}
              onChange={(e) => setFilterUser(e.target.value)}
            />
          </>
        }
        seg={{
          label: "Flagged",
          value: filterFlagged,
          onChange: setFilterFlagged,
          items: [
            { value: "", label: "All" },
            { value: "open", label: "To review" },
            { value: "true", label: "Flagged" },
            { value: "false", label: "Unflagged" },
          ],
        }}
        actions={
          <IconBtn
            icon="ui.sync"
            label="Check for new activity"
            tip="Refresh (Google is polled every 30 min)"
            disabled={refreshing}
            aria-busy={refreshing || undefined}
            onClick={handleRefresh}
          />
        }
      />

      <section className="ok-card">
        <Head
          icon="ui.activity"
          tone="brand"
          title="Events"
          tools={
            openCount > 0 ? (
              <>
                <Status kind="attention" label={`${openCount >= 500 ? "500+" : openCount} to review`} />
                <Btn size="sm" kind="text" onClick={() => setFilterFlagged("open")}>
                  Show them
                </Btn>
                <Btn size="sm" kind="tonal" icon="status.check" loading={acking === "all"} onClick={acknowledgeAll}>
                  Acknowledge all
                </Btn>
              </>
            ) : null
          }
        />
        {loading ? (
          <Skeleton kind="row" n={8} />
        ) : loadError ? (
          <ErrorState text="Couldn't load Workspace activity." onRetry={fetchEvents} />
        ) : (
          <Table
            caption="Google Workspace events, newest first"
            cols={cols}
            rows={filteredEvents}
            n={50}
            empty={
              <Empty
                icon={anyFilter ? "ui.filter" : "ui.activity"}
                text={anyFilter ? "No events match these filters." : "No Workspace activity yet."}
                action={anyFilter ? { label: "Clear filters", icon: "ui.close", onClick: clear } : undefined}
              />
            }
          />
        )}
      </section>
    </>
  );
}

/* ── Shared: per-account expandable rows (Connected apps, Devices) ───── */

function AccountRows({ users, countKey, noun, expanded, onToggle, onRefresh, syncing, renderDetail }) {
  const [all, setAll] = useState(false);
  const shown = all ? users : users.slice(0, 50);
  return (
    <>
      <ul className="ov-coll">
        {shown.map((u) => {
          const open = expanded === u.userEmail;
          const n = u[countKey] ?? 0;
          return (
            <li key={u.userEmail}>
              <div className="ov-coll-row ov-wa-row">
                <button
                  type="button"
                  className="ov-coll-toggle"
                  aria-expanded={open}
                  aria-controls={`wa-${u.userEmail}`}
                  onClick={() => onToggle(u.userEmail)}
                >
                  <Icon name="ui.chev-right" size={16} className="ov-chev" />
                  <span className="ov-cell-main ok-ell">{u.userEmail}</span>
                </button>
                <span className="ov-coll-n ok-num">
                  {n} <span className="ov-sub">{n === 1 ? noun : `${noun}s`}</span>
                </span>
                <span className="ov-row-actions">
                  <IconBtn
                    icon="ui.sync"
                    size="sm"
                    label={`Refresh ${u.userEmail}`}
                    tip="Refresh from Google"
                    disabled={syncing === u.userEmail}
                    aria-busy={syncing === u.userEmail || undefined}
                    onClick={() => onRefresh(u.userEmail)}
                  />
                </span>
              </div>
              {open && (
                <div id={`wa-${u.userEmail}`} className="ov-wa-detail">
                  {renderDetail(u.userEmail)}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {!all && users.length > 50 && (
        <Btn kind="text" size="sm" className="ok-showall" onClick={() => setAll(true)}>
          Show all {users.length}
        </Btn>
      )}
    </>
  );
}

function DetailState({ syncing, error, onRetry, emptyText, children }) {
  if (syncing) return <Skeleton kind="row" n={2} />;
  if (error) return <ErrorState text={error} onRetry={onRetry} />;
  if (!React.Children.count(children)) return <p className="ov-sub">{emptyText}</p>;
  return children;
}

/* ── Connected apps ───────────────────────────────────────────────────── */

function ConnectedAppsTab() {
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [filterText, setFilterText] = useState("");
  const [expandedUser, setExpandedUser] = useState(null);
  const [appsByUser, setAppsByUser] = useState({});
  const [syncingUser, setSyncingUser] = useState(null);
  const [errorByUser, setErrorByUser] = useState({});

  const syncAllAndLoad = async () => {
    setLoadError(false);
    setUsersLoading(true);
    try {
      // Sync every account once on load so counts are right away accurate
      // (slower than a plain list, but expanding any account is then instant).
      const { data: allApps } = await api.post("/workspace-activity/connected-apps/sync");
      const grouped = {};
      for (const app of allApps) (grouped[app.userEmail] = grouped[app.userEmail] || []).push(app);
      setAppsByUser(grouped);
      const { data: userList } = await api.get("/workspace-activity/connected-apps/users");
      setUsers(userList);
    } catch {
      setLoadError(true);
    } finally {
      setUsersLoading(false);
    }
  };

  useEffect(() => {
    syncAllAndLoad();
  }, []);

  const filteredUsers = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return q ? users.filter((u) => u.userEmail.toLowerCase().includes(q)) : users;
  }, [users, filterText]);

  const syncUser = async (userEmail) => {
    setSyncingUser(userEmail);
    setErrorByUser((prev) => ({ ...prev, [userEmail]: null }));
    try {
      const { data } = await api.post(`/workspace-activity/connected-apps/sync/${encodeURIComponent(userEmail)}`);
      setAppsByUser((prev) => ({ ...prev, [userEmail]: data }));
      setUsers((prev) => prev.map((u) => (u.userEmail === userEmail ? { ...u, appCount: data.length } : u)));
    } catch {
      setErrorByUser((prev) => ({ ...prev, [userEmail]: "Failed to sync this account." }));
    } finally {
      setSyncingUser(null);
    }
  };

  const renderDetail = (userEmail) => (
    <DetailState
      syncing={syncingUser === userEmail}
      error={errorByUser[userEmail]}
      onRetry={() => syncUser(userEmail)}
      emptyText="No connected apps."
    >
      {(appsByUser[userEmail] || []).map((app) => (
        <div key={app.id} className="ok-mini ov-wa-item">
          <ChipIcon icon="object.connector" tone="brand" />
          <span className="ok-grow ov-mini-txt">
            <span className="ov-cell-main ov-cell-wrap">{app.appName || app.clientId}</span>
            <span className="ov-sub ov-cell-wrap" data-tip={(app.scopes || []).join(", ") || undefined}>
              {(app.scopes || []).join(", ") || "No scopes reported"}
            </span>
          </span>
          <span className="end">
            {app.nativeApp && <Tag>Native</Tag>}
            <span className="ov-sub ok-nowrap">Synced {fmt(app.lastSeenAt)}</span>
          </span>
        </div>
      ))}
    </DetailState>
  );

  return (
    <>
      <FilterBar pills={<SearchBox placeholder="Search accounts" value={filterText} onChange={setFilterText} />} />
      <section className="ok-card">
        <Head icon="object.connector" tone="brand" title="Connected apps" tools={<span className="ov-sub ok-num">{filteredUsers.length}</span>} />
        {usersLoading ? (
          <Skeleton kind="row" n={6} />
        ) : loadError ? (
          <ErrorState text="Couldn't sync connected apps from Google." onRetry={syncAllAndLoad} />
        ) : filteredUsers.length === 0 ? (
          <Empty icon={filterText ? "ui.filter" : "object.connector"} text={filterText ? "No accounts match." : "No Workspace accounts yet."} />
        ) : (
          <AccountRows
            users={filteredUsers}
            countKey="appCount"
            noun="app"
            expanded={expandedUser}
            onToggle={(email) => setExpandedUser((prev) => (prev === email ? null : email))}
            onRefresh={syncUser}
            syncing={syncingUser}
            renderDetail={renderDetail}
          />
        )}
      </section>
    </>
  );
}

/* ── Devices ──────────────────────────────────────────────────────────── */

function DevicesTab() {
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [filterText, setFilterText] = useState("");
  const [expandedUser, setExpandedUser] = useState(null);
  const [devicesByUser, setDevicesByUser] = useState({});
  const [syncingUser, setSyncingUser] = useState(null);
  const [errorByUser, setErrorByUser] = useState({});

  const loadUsers = async () => {
    setLoadError(false);
    setUsersLoading(true);
    try {
      const { data } = await api.get("/workspace-activity/devices/users");
      setUsers(data);
    } catch {
      setLoadError(true);
    } finally {
      setUsersLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const filteredUsers = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return q ? users.filter((u) => u.userEmail.toLowerCase().includes(q)) : users;
  }, [users, filterText]);

  const syncUser = async (userEmail) => {
    setSyncingUser(userEmail);
    setErrorByUser((prev) => ({ ...prev, [userEmail]: null }));
    try {
      const { data } = await api.post(`/workspace-activity/devices/sync/${encodeURIComponent(userEmail)}`);
      setDevicesByUser((prev) => ({ ...prev, [userEmail]: data }));
      setUsers((prev) => prev.map((u) => (u.userEmail === userEmail ? { ...u, deviceCount: data.length } : u)));
    } catch {
      setErrorByUser((prev) => ({ ...prev, [userEmail]: "Failed to sync this account." }));
    } finally {
      setSyncingUser(null);
    }
  };

  const toggleUser = (userEmail) => {
    const collapsing = expandedUser === userEmail;
    setExpandedUser(collapsing ? null : userEmail);
    // Sync only the first time an account opens this session (a per-account
    // Cloud Identity query, not the slow org sweep); Refresh forces it.
    if (!collapsing && !devicesByUser[userEmail]) syncUser(userEmail);
  };

  const renderDetail = (userEmail) => (
    <DetailState
      syncing={syncingUser === userEmail}
      error={errorByUser[userEmail]}
      onRetry={() => syncUser(userEmail)}
      emptyText="No devices found."
    >
      {(devicesByUser[userEmail] || []).map((device) => {
        const [stateLabel, stateTone] = MANAGEMENT_STATE[device.managementState] || [device.managementState || "–", "neutral"];
        return (
          <div key={device.id} className="ok-mini ov-wa-item">
            <ChipIcon icon="ui.phone-screen" tone="neutral" />
            <span className="ok-grow ov-mini-txt">
              <span className="ov-cell-main">{formatDeviceType(device.deviceType)}</span>
              <span className="ov-sub">
                {device.model || "Unknown model"}
                {device.osVersion ? ` · ${device.osVersion}` : ""}
              </span>
            </span>
            <span className="end">
              <Tag tone={stateTone}>{stateLabel}</Tag>
              <span className="ov-sub ok-nowrap">{device.lastSyncTime ? `Synced ${fmt(device.lastSyncTime)}` : "Never synced"}</span>
            </span>
          </div>
        );
      })}
    </DetailState>
  );

  return (
    <>
      <FilterBar pills={<SearchBox placeholder="Search accounts" value={filterText} onChange={setFilterText} />} />
      <section className="ok-card">
        <Head icon="ui.phone-screen" tone="neutral" title="Devices" tools={<span className="ov-sub ok-num">{filteredUsers.length}</span>} />
        {usersLoading ? (
          <Skeleton kind="row" n={6} />
        ) : loadError ? (
          <ErrorState text="Couldn't load Workspace accounts." onRetry={loadUsers} />
        ) : filteredUsers.length === 0 ? (
          <Empty icon={filterText ? "ui.filter" : "ui.phone-screen"} text={filterText ? "No accounts match." : "No Workspace accounts yet."} />
        ) : (
          <AccountRows
            users={filteredUsers}
            countKey="deviceCount"
            noun="device"
            expanded={expandedUser}
            onToggle={toggleUser}
            onRefresh={(email) => {
              setExpandedUser(email);
              syncUser(email);
            }}
            syncing={syncingUser}
            renderDetail={renderDetail}
          />
        )}
      </section>
    </>
  );
}

/* ── Recovery ─────────────────────────────────────────────────────────── */

function RecoveryTab() {
  const pop = usePop();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [filterText, setFilterText] = useState("");
  const [syncingUser, setSyncingUser] = useState(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [error, setError] = useState(null);

  const loadUsers = async () => {
    setLoadError(false);
    try {
      const { data } = await api.get("/workspace-activity/recovery/users");
      setUsers(data);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const filteredUsers = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.userEmail.toLowerCase().includes(q) ||
        (u.recoveryEmail || "").toLowerCase().includes(q) ||
        (u.recoveryPhone || "").toLowerCase().includes(q),
    );
  }, [users, filterText]);

  const syncUser = async (userEmail) => {
    setSyncingUser(userEmail);
    setError(null);
    try {
      const { data } = await api.post(`/workspace-activity/recovery/sync/${encodeURIComponent(userEmail)}`);
      setUsers((prev) =>
        prev.map((u) =>
          u.userEmail === userEmail
            ? {
                ...u,
                recoveryEmail: data?.recoveryEmail ?? null,
                recoveryPhone: data?.recoveryPhone ?? null,
                lastSyncedAt: data?.lastSyncedAt ?? new Date().toISOString(),
              }
            : u,
        ),
      );
    } catch {
      setError(`Failed to refresh ${userEmail}.`);
      pop("Couldn't refresh", { kind: "failed" });
    } finally {
      setSyncingUser(null);
    }
  };

  const syncAll = async () => {
    setSyncingAll(true);
    setError(null);
    try {
      await api.post("/workspace-activity/recovery/sync");
      await loadUsers();
      pop("Synced from Google");
    } catch {
      setError("Failed to sync from Google.");
      pop("Couldn't sync", { kind: "failed" });
    } finally {
      setSyncingAll(false);
    }
  };

  const notSet = <span className="ov-sub">Not set</span>;
  const cols = [
    { key: "userEmail", label: "Account", render: (u) => <span className="ov-cell-main">{u.userEmail}</span> },
    { key: "recoveryEmail", label: "Recovery email", render: (u) => u.recoveryEmail || notSet },
    { key: "recoveryPhone", label: "Recovery phone", render: (u) => u.recoveryPhone || notSet },
    {
      key: "lastSyncedAt",
      label: "Last synced",
      sortValue: (u) => (u.lastSyncedAt ? new Date(u.lastSyncedAt).getTime() : null),
      render: (u) => (u.lastSyncedAt ? fmt(u.lastSyncedAt) : <span className="ov-sub">Never</span>),
    },
    {
      key: "actions",
      label: <span className="ok-sr">Actions</span>,
      sortable: false,
      num: true,
      render: (u) => (
        <IconBtn
          icon="ui.sync"
          size="sm"
          label={`Refresh ${u.userEmail}`}
          tip="Refresh from Google"
          disabled={syncingUser === u.userEmail}
          aria-busy={syncingUser === u.userEmail || undefined}
          onClick={() => syncUser(u.userEmail)}
        />
      ),
    },
  ];

  return (
    <>
      <FilterBar
        pills={<SearchBox placeholder="Search account, email or phone" value={filterText} onChange={setFilterText} />}
        actions={
          <Btn kind="filled" icon="ui.sync" loading={syncingAll} onClick={syncAll}>
            Sync all from Google
          </Btn>
        }
      />
      {error && (
        <div className="ov-mpage-error" role="alert">
          <span>{error}</span>
          <IconBtn icon="ui.close" size="sm" label="Dismiss" onClick={() => setError(null)} />
        </div>
      )}
      <section className="ok-card">
        {/* Admin-set only: Google's admin API doesn't expose the recovery
            info a user set for themselves, so blank means no admin-set one. */}
        <Head icon="ui.mail" tone="people" title="Admin-set recovery contacts" tools={<span className="ov-sub ok-num">{filteredUsers.length}</span>} />
        {loading ? (
          <Skeleton kind="row" n={6} />
        ) : loadError ? (
          <ErrorState text="Couldn't load Workspace accounts." onRetry={loadUsers} />
        ) : (
          <Table
            caption="Admin-set recovery email and phone per Workspace account"
            cols={cols}
            rows={filteredUsers}
            n={50}
            empty={<Empty icon={filterText ? "ui.filter" : "ui.mail"} text={filterText ? "No accounts match." : "No Workspace accounts yet."} />}
          />
        )}
      </section>
    </>
  );
}

/* ── Page ─────────────────────────────────────────────────────────────── */

const TABS = [
  { value: "activity", label: "Events", icon: "ui.activity" },
  { value: "connected-apps", label: "Connected apps", icon: "object.connector" },
  { value: "devices", label: "Devices", icon: "ui.phone-screen" },
  { value: "recovery", label: "Recovery", icon: "ui.mail" },
];

export default function WorkspaceActivity() {
  const [tab, setTab] = useState("activity");

  return (
    <div className="page ov-mpage">
      <div className="page-inner">
        <Tabs idBase="wa" label="Workspace activity" items={TABS} value={tab} onChange={setTab} />
        <TabPanel idBase="wa" value={tab} className="ov-form-stack ov-tabpanel">
          {tab === "activity" ? (
            <ActivityLogTab />
          ) : tab === "connected-apps" ? (
            <ConnectedAppsTab />
          ) : tab === "devices" ? (
            <DevicesTab />
          ) : (
            <RecoveryTab />
          )}
        </TabPanel>
      </div>
    </div>
  );
}
