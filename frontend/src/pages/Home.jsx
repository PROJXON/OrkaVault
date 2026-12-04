import React, { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import api from "../lib/api";
import { useAuth } from "../lib/authContext";
import { publishLoop } from "../lib/loop";
import { vaultHealth } from "../lib/vaultHealth";
import { isNote } from "../lib/entryTypes";
import { entryIcon, entryTone, formatRequestType, formatDate } from "./vault/vaultUtils";
import {
  Btn,
  ChipIcon,
  Dial,
  Empty,
  ErrorState,
  Head,
  LoopCard,
  NextStep,
  Skeleton,
  StatTile,
  StatTiles,
  Status,
  Table,
  Tile,
} from "../components/kit";

/*
 * Home (Phase 9, R17; V2-BASELINE V7 "the home answers what now"). The
 * landing page for every role after sign-in. One GET /api/home (scoped by
 * the server on the REAL role) plus GET /api/accounts for the headline dial,
 * which must be the same number as the Vault's (lib/vaultHealth.js, R6).
 *
 * Order: greeting → Your next step (the page's one filled button) → Vault
 * health + stat tiles → Most accessed → Requests | Coming up → (staff)
 * Needs you | This week → Your approvals → (admin) admin tiles.
 *
 * A role preview ("View as") only hides sections here; the numbers are
 * still the real role's, and the server never sends more than that role
 * may see.
 */

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function ago(d) {
  const ms = Date.now() - new Date(d).getTime();
  if (ms < MIN) return "just now";
  if (ms < HOUR) return `${Math.floor(ms / MIN)} min ago`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)} h ago`;
  return plural(Math.floor(ms / DAY), "day") + " ago";
}

function left(d) {
  const ms = new Date(d).getTime() - Date.now();
  if (ms <= 0) return "ended";
  if (ms < MIN) return "under a minute left";
  if (ms < HOUR) return `${Math.floor(ms / MIN)} min left`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)} h ${Math.floor((ms % HOUR) / MIN)} min left`;
  return plural(Math.floor(ms / DAY), "day") + " left";
}

const sameDay = (a, b) => a.toDateString() === b.toDateString();
function when(d) {
  const t = new Date(d);
  const time = t.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (sameDay(t, new Date())) return `today ${time}`;
  return `${t.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}, ${time}`;
}

function fmtMinutes(m) {
  if (m == null) return "–";
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${(m / 60).toFixed(1)} h`;
  return `${(m / 1440).toFixed(1)} d`;
}

function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - yearStart) / DAY + 1) / 7);
}

function greeting(now) {
  const h = now.getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

const pct = (n, of) => (of > 0 ? Math.round((n / of) * 100) : null);

/* A compact clickable list row (the Vault dashboard's .ok-mini pattern). */
function MiniRow({ lead, title, sub, end, onClick, disabled }) {
  return (
    <button type="button" className="ok-mini ov-mini" onClick={onClick} disabled={disabled || !onClick}>
      {lead}
      <span className="ok-grow ov-mini-txt">
        <span className="ok-ell">{title}</span>
        {sub && <span className="ov-sub ok-ell">{sub}</span>}
      </span>
      {end && <span className="end">{end}</span>}
    </button>
  );
}

/* A leaderboard row with a bar (DS .ok-lrow + .ok-bar). */
function BarRow({ rank, icon, tone, label, value, max }) {
  const w = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <div className="ok-lrow">
      <span className="rk">{rank}</span>
      <ChipIcon icon={icon} tone={tone} />
      <span className="ok-ell">{label}</span>
      <span className="ok-bar plain" aria-hidden="true">
        <span className="val" style={{ width: `${w}%` }} />
      </span>
      <span className="v ok-num">{value}</span>
    </div>
  );
}

function Card({ id, icon, tone, title, tools, children }) {
  return (
    <section id={id} className="ok-card">
      <Head icon={icon} tone={tone} title={title} tools={tools} />
      {children}
    </section>
  );
}

const linkTool = (to, label) => (
  <Btn as={Link} to={to} kind="text" size="sm" iconEnd="ui.next">
    {label}
  </Btn>
);

export default function Home() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [data, setData] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [, setTick] = useState(0);

  const role = user.role; // the previewed role decides what's shown (UX only)
  const isStaff = role === "MANAGER" || role === "ADMIN";
  const isAdmin = role === "ADMIN";

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const [home, accts] = await Promise.all([api.get("/home"), api.get("/accounts")]);
      setData(home.data);
      setAccounts(Array.isArray(accts.data) ? accts.data : []);
      if (home.data.loop !== undefined) publishLoop(home.data.loop);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Countdowns ("2 h 5 min left") move without a reload.
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 30000);
    return () => clearInterval(id);
  }, []);

  // The sidebar ring links to /home#loop.
  useEffect(() => {
    if (!data || location.hash !== "#loop") return;
    document.getElementById("loop")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [data, location.hash]);

  const now = new Date();
  const firstName = (user.name || "").trim().split(/\s+/)[0];
  const kicker = `${now.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })} · Week ${isoWeek(now)}`;
  const openEntry = (id) => navigate(`/vault?select=${encodeURIComponent(id)}`);
  const fixPage = isAdmin ? "/health" : "/my-collections";

  const header = (
    <header className="ok-pagehead">
      <div>
        <div className="ok-kicker">{kicker}</div>
        <h1 className="ok-title">
          {greeting(now)}
          {firstName ? `, ${firstName}` : ""}
        </h1>
      </div>
    </header>
  );

  if (loading && !data) {
    return (
      <div className="page ov-home">
        <div className="page-inner">
          {header}
          <Skeleton kind="card" />
          <div className="ov-home-sec">
            <Skeleton kind="stat" n={3} />
          </div>
          <div className="ov-home-sec">
            <Skeleton kind="tile" n={3} />
          </div>
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="page ov-home">
        <div className="page-inner">
          {header}
          <ErrorState text="Couldn't load your Home page." onRetry={load} busy={loading} />
        </div>
      </div>
    );
  }

  // ---- Your next step (a staff/admin step is hidden while previewing a lower role)
  let step = data.nextStep;
  if (step && step.kind === "approve" && !isStaff) step = null;
  if (step && (step.kind === "signups" || step.kind === "alerts") && !isAdmin) step = null;
  let next;
  if (!step) {
    next = {
      title: "All clear",
      text: isStaff ? "Nothing needs you right now." : "Nothing needs you right now. Request access to an entry from the Vault when you need it.",
      action: "Open the Vault",
      go: () => navigate("/vault"),
    };
  } else if (step.kind === "reveal") {
    next = {
      title: `View ${step.accountName} before ${when(step.at)}`,
      text: "Your approval ends if you don't view it in time; then you'd need to request again.",
      action: "Open it",
      go: () => openEntry(step.accountId),
    };
  } else if (step.kind === "approve") {
    next = {
      title: `Review the request for ${step.accountName}`,
      text: `${plural(step.count, "request")} waiting · the oldest was sent ${ago(step.at)}.`,
      action: "Open Approvals",
      go: () => navigate("/approvals"),
    };
  } else if (step.kind === "signups") {
    next = {
      title: `${plural(step.count, "registration")} waiting for approval`,
      text: "New users can't sign in until an admin approves them.",
      action: "Review",
      go: () => navigate("/users"),
    };
  } else {
    next = {
      title: `${plural(step.count, "Workspace alert")} to review`,
      text: "Check each flagged event, then acknowledge it.",
      action: "Review",
      go: () => navigate("/workspace-activity"),
    };
  }

  // ---- Headline + tiles
  const health = vaultHealth(accounts);
  const activeGrants = accounts.filter((a) => a.hasGrant).length;
  const pendingMine = data.currentRequests.filter((r) => r.status === "PENDING").length;

  // ---- Needs you (staff): only what has a count
  const scope = data.scope;
  const admin = data.admin;
  const needs = [];
  if (isStaff && scope) {
    if (scope.pendingApprovals > 0)
      needs.push({
        icon: "object.approval",
        tone: "warning",
        title: plural(scope.pendingApprovals, "access request"),
        sub: scope.oldestPendingAt ? `oldest sent ${ago(scope.oldestPendingAt)}` : null,
        to: "/approvals",
      });
    if (scope.rotationsOverdue > 0)
      needs.push({ icon: "ui.sync", tone: "error", title: `${plural(scope.rotationsOverdue, "rotation")} overdue`, to: fixPage });
    if (scope.weakLogins > 0)
      needs.push({ icon: "status.broken", tone: "error", title: plural(scope.weakLogins, "weak password"), to: fixPage });
  }
  if (isAdmin && admin) {
    if (admin.pendingUsers > 0)
      needs.push({ icon: "ui.user-add", tone: "people", title: `${plural(admin.pendingUsers, "registration")} to approve`, to: "/users" });
    if (admin.openAlerts > 0)
      needs.push({ icon: "ui.bell-ring", tone: "warning", title: `${plural(admin.openAlerts, "Workspace alert")} to review`, to: "/workspace-activity" });
  }

  const approvals = data.approvals;
  const typeMax = approvals ? Math.max(...Object.values(approvals.scope.byType)) : 0;
  const topMax = approvals?.scope.topRequested.length ? approvals.scope.topRequested[0].count : 0;
  const decidedMine = approvals ? approvals.mine.approved + approvals.mine.denied : 0;
  const decidedScope = approvals ? approvals.scope.approved + approvals.scope.denied : 0;
  const managerNoCollections = role === "MANAGER" && scope && scope.collections === 0;

  return (
    <div className="page ov-home">
      <div className="page-inner">
        {header}

        <NextStep title={next.title} text={next.text} action={next.action} onAction={next.go} />

        {/* Vault health (R6: the same number as the Vault dashboard) + my numbers */}
        <section className="ok-card ov-home-sec ov-home-hero">
          <Dial value={health} label="Vault health" size={132} />
          <StatTiles className="ok-grow">
            <StatTile label="Entries" icon="ui.catalog" value={String(accounts.length)} />
            <StatTile label="My active grants" icon="ui.key" value={String(activeGrants)} />
            <StatTile label="My pending requests" icon="status.progress" value={String(pendingMine)} />
          </StatTiles>
        </section>

        {/* Most accessed: the caller's own reveals, last 90 days */}
        <section className="ov-home-sec">
          <Head icon="ui.history" tone="brand" title="Most accessed" tools={linkTool("/vault", "Open the Vault")} />
          {data.mostAccessed.length === 0 ? (
            <Empty
              icon="ui.key"
              text="Entries you open will show up here."
              action={{ label: "Go to the Vault", icon: "ui.key", onClick: () => navigate("/vault") }}
            />
          ) : (
            <div className="ok-tiles">
              {data.mostAccessed.map((a) => (
                <Tile
                  key={a.id}
                  icon={entryIcon(a)}
                  tone={entryTone(a)}
                  title={a.name}
                  meta={
                    <span className="ov-sub">
                      Opened {plural(a.count, "time")} · last {ago(a.lastAt)}
                    </span>
                  }
                  health={isNote(a) ? null : a.healthScore}
                  onSelect={() => openEntry(a.id)}
                />
              ))}
            </div>
          )}
        </section>

        <div className="ok-grid2 ov-home-sec ov-home-grid">
          <Card icon="object.form" tone="brand" title="My requests" tools={linkTool("/requests", "Show all")}>
            {data.currentRequests.length === 0 && data.pastRequests.length === 0 ? (
              <Empty
                icon="ui.inbox"
                text="No requests yet. Request access to an entry from the Vault."
                action={{ label: "Request access", icon: "ui.key", onClick: () => navigate("/vault") }}
              />
            ) : (
              <>
                {data.currentRequests.length > 0 && <div className="ok-kicker ov-home-kick">Current</div>}
                {data.currentRequests.map((r) => {
                  let sub = formatRequestType(r.requestType);
                  let kind = "progress";
                  let label = "Pending";
                  if (r.status === "PENDING") {
                    sub += ` · sent ${ago(r.submittedAt)}`;
                  } else {
                    kind = "done";
                    label = "Approved";
                    const g = r.grant;
                    if (!g.expiresAt) sub += " · ongoing access";
                    else if (!g.firstRevealedAt) sub += ` · view within ${left(g.expiresAt).replace(" left", "")}`;
                    else sub += ` · ${left(g.expiresAt)}`;
                  }
                  return (
                    <MiniRow
                      key={r.id}
                      lead={<Status kind={kind} label={label} iconOnly />}
                      title={r.account.name}
                      sub={sub}
                      onClick={() => openEntry(r.account.id)}
                    />
                  );
                })}
                {data.pastRequests.length > 0 && <div className="ok-kicker ov-home-kick">Past</div>}
                {data.pastRequests.map((r) => (
                  <MiniRow
                    key={r.id}
                    lead={<Status kind={r.outcome === "DENIED" ? "broken" : "todo"} label={r.outcome === "DENIED" ? "Denied" : "Ended"} iconOnly />}
                    title={r.account.name}
                    sub={`${formatRequestType(r.requestType)} · ${r.outcome === "DENIED" ? "denied" : "ended"} · ${formatDate(r.actionedAt || r.submittedAt)}`}
                    onClick={() => openEntry(r.account.id)}
                  />
                ))}
              </>
            )}
          </Card>

          <Card icon="ui.timer" tone="insight" title="Coming up">
            {data.comingUp.filter((c) => isStaff || c.kind !== "rotation").length === 0 ? (
              <Empty icon="ui.calendar" text="Nothing due in the next 7 days." tone="success" />
            ) : (
              data.comingUp
                .filter((c) => isStaff || c.kind !== "rotation")
                .map((c) => {
                  const spec =
                    c.kind === "view-by"
                      ? { icon: "ui.timer", tone: "warning", title: `View ${c.accountName}`, sub: "approved, not viewed yet" }
                      : c.kind === "grant-ends"
                        ? { icon: "ui.clock", tone: "insight", title: c.accountName, sub: "your access ends" }
                        : { icon: "ui.sync", tone: "brand", title: `Rotate ${c.accountName}`, sub: "rotation due" };
                  return (
                    <MiniRow
                      key={`${c.kind}-${c.accountId}`}
                      lead={<ChipIcon icon={spec.icon} tone={spec.tone} />}
                      title={spec.title}
                      sub={spec.sub}
                      end={<span className="ov-sub ok-nowrap">{when(c.at)}</span>}
                      onClick={() => openEntry(c.accountId)}
                    />
                  );
                })
            )}
          </Card>
        </div>

        {isStaff && scope && (
          <div className="ok-grid2 ov-home-sec ov-home-grid">
            <Card
              icon="status.attention"
              tone="warning"
              title="Needs you"
              tools={needs.length ? <span className="ok-count-pill">{needs.length}</span> : null}
            >
              {managerNoCollections ? (
                <Empty icon="ui.folder-open" text="You don't manage any collections yet. An admin assigns them." />
              ) : needs.length === 0 ? (
                <Empty icon="status.done" tone="success" text="Nothing needs you. Everything in your scope is current." />
              ) : (
                needs.map((n) => (
                  <MiniRow
                    key={n.title}
                    lead={<ChipIcon icon={n.icon} tone={n.tone} />}
                    title={n.title}
                    sub={n.sub}
                    end={<span className="ov-sub">Open</span>}
                    onClick={() => navigate(n.to)}
                  />
                ))
              )}
            </Card>

            {data.loop ? (
              <Card id="loop" icon="object.checkin" tone="work" title="This week">
                <LoopCard
                  done={data.loop.done}
                  total={data.loop.total}
                  complete="Week complete"
                  chain={data.loop.chain}
                  steps={data.loop.steps}
                />
                <p className="ov-sub ov-home-note">
                  A step checks itself the first time it's clear this week and stays checked until Monday.
                </p>
              </Card>
            ) : (
              <Card id="loop" icon="object.checkin" tone="work" title="This week">
                <Empty icon="ui.folder-open" text="Your weekly progress starts once you manage a collection." />
              </Card>
            )}
          </div>
        )}

        {isStaff && approvals && !managerNoCollections && (
          <section className="ok-card ov-home-sec">
            <Head
              icon="object.approval"
              tone="brand"
              title={`Your approvals · last ${approvals.days} days`}
              tools={linkTool("/approvals", "Open Approvals")}
            />
            <StatTiles>
              <StatTile label="You decided" icon="status.done" value={String(decidedMine)} />
              <StatTile
                label="You approved"
                icon="object.approval"
                value={decidedMine ? `${approvals.mine.approved} of ${decidedMine}` : "–"}
              />
              <StatTile label="Your median time to decide" icon="ui.timer" value={fmtMinutes(approvals.mine.medianMinutes)} />
              <StatTile
                label={isAdmin ? "Requests received (all)" : "Requests received (your collections)"}
                icon="ui.inbox"
                value={String(approvals.scope.received)}
              />
              <StatTile
                label="Approved, of decided"
                icon="status.check"
                value={pct(approvals.scope.approved, decidedScope) == null ? "–" : `${pct(approvals.scope.approved, decidedScope)}%`}
              />
            </StatTiles>

            <div className="ok-grid2 ov-home-sub">
              <div>
                <div className="ok-kicker ov-home-kick">Requests by type</div>
                {approvals.scope.received === 0 ? (
                  <p className="ov-sub">No requests in the last {approvals.days} days.</p>
                ) : (
                  <div className="ok-lead">
                    {[
                      ["VIEW_90S", "ui.view"],
                      ["TEMP_24H", "ui.clock"],
                      ["ONGOING", "ui.key"],
                    ].map(([t, icon], i) => (
                      <BarRow
                        key={t}
                        rank={i + 1}
                        icon={icon}
                        tone="brand"
                        label={formatRequestType(t)}
                        value={approvals.scope.byType[t] || 0}
                        max={typeMax}
                      />
                    ))}
                  </div>
                )}
              </div>
              <div>
                <div className="ok-kicker ov-home-kick">Most requested entries</div>
                {approvals.scope.topRequested.length === 0 ? (
                  <p className="ov-sub">No requests in the last {approvals.days} days.</p>
                ) : (
                  <div className="ok-lead">
                    {approvals.scope.topRequested.map((a, i) => (
                      <BarRow
                        key={a.id}
                        rank={i + 1}
                        icon={entryIcon(a)}
                        tone={entryTone(a)}
                        label={a.name}
                        value={a.count}
                        max={topMax}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>

            {isAdmin && approvals.approvers && (
              <div className="ov-home-sub">
                <div className="ok-kicker ov-home-kick">By approver</div>
                <Table
                  caption="Decisions per approver, last 30 days"
                  rowKey={(r) => r.userId}
                  n={6}
                  rows={approvals.approvers}
                  empty={<p className="ov-sub">No decisions in the last {approvals.days} days.</p>}
                  cols={[
                    { key: "name", label: "Approver" },
                    { key: "decided", label: "Decided", num: true },
                    { key: "medianMinutes", label: "Median time", num: true, render: (r) => fmtMinutes(r.medianMinutes) },
                  ]}
                />
              </div>
            )}
          </section>
        )}

        {isAdmin && admin && (
          <section className="ov-home-sec">
            <Head icon="ui.admin" tone="neutral" title="Admin" />
            <StatTiles>
              <StatTile label="Flagged Workspace events (7 days)" icon="ui.flag" value={String(admin.flaggedThisWeek)} />
              <StatTile label="Users leaving (14 days)" icon="ui.logout" value={String(admin.usersEnding)} />
              <StatTile label="API keys expiring (7 days)" icon="ui.key" value={String(admin.apiKeysExpiring)} />
              <StatTile label="QR codes pending" icon="ui.screenshot" value={String(admin.qrPending)} />
            </StatTiles>
          </section>
        )}
      </div>
    </div>
  );
}
