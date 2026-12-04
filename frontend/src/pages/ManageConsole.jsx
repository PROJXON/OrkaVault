import React, { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import api from "../lib/api";
import { useTheme } from "../lib/themeContext";
import { Bar, Doughnut } from "react-chartjs-2";
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, Tooltip, ArcElement } from "chart.js";
import { Btn, ChipIcon, Empty, ErrorState, Head, Skeleton, StatTile, StatTiles } from "../components/kit";

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip, ArcElement);

/*
 * Manage console (Phase 10, ADMIN). Reports only: the nav tiles it used to
 * have duplicated the sidebar (noise test), and its health tile moved to
 * Home in Phase 9. Charts follow reporting/REPORTING.md: no captions, series
 * colours from the DS tokens --c1…c8 (read at runtime so dark and
 * Accessibility mode recolour them), tooltips raised white, animate once.
 * Chart.js stays; only its options change. Workspace numbers read what's
 * already synced and never trigger a Google sync.
 * MANAGERs no longer reach this page (nav + route are ADMIN-only): for them
 * it was only links, and GET /api/directory is ADMIN-only on the server.
 */

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
function readPalette() {
  return {
    series: ["--c1", "--c2", "--c3", "--c4", "--c5", "--c6", "--c7", "--c8"].map(css),
    good: css("--success-solid"),
    warn: css("--warning-solid"),
    bad: css("--error-solid"),
    muted: css("--border-subtle"),
    ink: css("--text-primary"),
    ink2: css("--text-secondary"),
    grid: css("--hairline"),
    surface: css("--bg-surface"),
    font: css("--font-sans"),
  };
}

const MAX_SLICES = 7; // + "Other" = the 8 DS series colours

function Legend({ items }) {
  return (
    <div className="ov-legend">
      {items.map((it) => (
        <div key={it.label} className="ov-legend-row">
          <span className="sw" style={{ background: it.color }} aria-hidden="true" />
          <span className="ok-ell ok-grow">{it.label}</span>
          <span className="ok-num v">{it.value}</span>
        </div>
      ))}
    </div>
  );
}

export default function ManageConsole() {
  const { theme, a11y } = useTheme();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [apps, setApps] = useState(null);
  const [appsLoading, setAppsLoading] = useState(true);
  const [pal, setPal] = useState(null);
  const drawn = useRef(false);

  // ThemeProvider sets data-theme in its own effect, which runs after ours:
  // read the tokens on the next frame.
  useEffect(() => {
    const id = requestAnimationFrame(() => setPal(readPalette()));
    return () => cancelAnimationFrame(id);
  }, [theme, a11y]);

  const fetchMetrics = async () => {
    setLoadError(false);
    setLoading(true);
    try {
      const response = await api.get("/directory");
      setData(response.data);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMetrics();
    Promise.all([api.get("/workspace-activity/connected-apps/users"), api.get("/workspace-activity/connected-apps/top?limit=5")])
      .then(([u, t]) => setApps({ users: u.data, top: t.data }))
      .catch(() => setApps(null))
      .finally(() => setAppsLoading(false));
  }, []);

  // Animate once: the first draw only, never on a theme change.
  const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const animation = !drawn.current && !reduce && !a11y ? { duration: 360 } : false;
  useEffect(() => {
    if (pal && data) drawn.current = true;
  }, [pal, data]);

  if (loading || !pal) {
    return (
      <div className="page ov-mpage">
        <div className="page-inner">
          <Skeleton kind="stat" n={3} />
          <div className="ok-grid2">
            <Skeleton kind="card" />
            <Skeleton kind="card" />
          </div>
        </div>
      </div>
    );
  }
  if (loadError || !data) {
    return (
      <div className="page ov-mpage">
        <div className="page-inner">
          <section className="ok-card">
            <ErrorState text="Couldn't load the reports." onRetry={fetchMetrics} />
          </section>
        </div>
      </div>
    );
  }

  const m = data.metrics || {};
  const tooltip = {
    backgroundColor: pal.surface,
    titleColor: pal.ink,
    bodyColor: pal.ink,
    borderColor: pal.grid,
    borderWidth: 1,
    padding: 10,
    cornerRadius: 10,
    boxPadding: 4,
    titleFont: { family: pal.font, weight: "600" },
    bodyFont: { family: pal.font },
  };
  const arcOptions = { maintainAspectRatio: false, cutout: "68%", animation, plugins: { legend: { display: false }, tooltip } };

  // Audit events, last 7 days
  const activity = m.auditActivity || [];
  const barData = {
    labels: activity.map((a) => new Date(a.date).toLocaleDateString(undefined, { weekday: "short" })),
    datasets: [{ label: "Audit events", data: activity.map((a) => a.count), backgroundColor: pal.series[0], borderRadius: 6, maxBarThickness: 36 }],
  };
  const barOptions = {
    responsive: true,
    maintainAspectRatio: false,
    animation,
    plugins: { legend: { display: false }, tooltip: { ...tooltip, callbacks: { title: (items) => activity[items[0].dataIndex]?.date } } },
    scales: {
      x: { grid: { display: false }, border: { display: false }, ticks: { color: pal.ink2, font: { family: pal.font } } },
      y: { border: { display: false }, grid: { color: pal.grid }, ticks: { color: pal.ink2, precision: 0, font: { family: pal.font } } },
    },
  };

  // Entry health (good / attention / bad are the DS meaning colours)
  const hd = m.healthDistribution || { STRONG: 0, MEDIUM: 0, WEAK: 0 };
  const healthItems = [
    { label: "Strong", value: hd.STRONG || 0, color: pal.good },
    { label: "Medium", value: hd.MEDIUM || 0, color: pal.warn },
    { label: "Weak", value: hd.WEAK || 0, color: pal.bad },
  ];

  // Global vs domestic access requests
  const accessItems = [
    { label: "Global", value: m.globalRequestsCount || 0, color: pal.series[5] },
    { label: "Domestic", value: m.domesticRequestsCount || 0, color: pal.muted },
  ];

  const arc = (items) => ({
    labels: items.map((i) => i.label),
    datasets: [{ data: items.map((i) => i.value), backgroundColor: items.map((i) => i.color), borderWidth: 0, hoverOffset: 4 }],
  });

  // Connected apps per account: top accounts + "Other"
  const accts = (apps?.users || []).filter((u) => u.appCount > 0).sort((a, b) => b.appCount - a.appCount);
  const otherTotal = accts.slice(MAX_SLICES).reduce((s, u) => s + u.appCount, 0);
  const appItems = [
    ...accts.slice(0, MAX_SLICES).map((u, i) => ({ label: u.userEmail, value: u.appCount, color: pal.series[i] })),
    ...(otherTotal > 0 ? [{ label: "Other", value: otherTotal, color: pal.muted }] : []),
  ];
  const top = apps?.top || [];
  const topMax = Math.max(1, ...top.map((a) => a.count));

  return (
    <div className="page ov-mpage">
      <div className="page-inner">
        <StatTiles>
          <StatTile label="Personnel" icon="object.people" value={String(m.totalPersonnel || 0)} />
          <StatTile
            label="Audit events (7 days)"
            icon="ui.history"
            value={String(m.sevenDayAuditCount || 0)}
            series={activity.length > 1 ? activity.map((a) => a.count) : undefined}
          />
          <StatTile label="Global access requested" icon="ui.compass" value={String(m.globalRequestsCount || 0)} />
        </StatTiles>

        <section className="ok-card">
          <Head icon="ui.history" tone="brand" title="Audit events · 7 days" tools={<Btn as={Link} to="/audit" kind="text" size="sm" iconEnd="ui.next">Audit log</Btn>} />
          <div className="ov-chart-bar">
            <Bar data={barData} options={barOptions} aria-label="Audit events per day, last 7 days" role="img" />
          </div>
        </section>

        <div className="ok-grid2">
          <section className="ok-card">
            <Head icon="progress.shield" tone="success" title="Entry health" tools={<Btn as={Link} to="/health" kind="text" size="sm" iconEnd="ui.next">Health</Btn>} />
            <div className="ov-chart-arc">
              <div className="ov-chart-ring">
                <Doughnut data={arc(healthItems)} options={arcOptions} aria-label="Entries by health" role="img" />
              </div>
              <Legend items={healthItems} />
            </div>
          </section>
          <section className="ok-card">
            <Head icon="ui.compass" tone="insight" title="Global access requests" />
            <div className="ov-chart-arc">
              <div className="ov-chart-ring">
                <Doughnut data={arc(accessItems)} options={arcOptions} aria-label="Access requests, global and domestic" role="img" />
              </div>
              <Legend items={accessItems} />
            </div>
          </section>
        </div>

        <div className="ok-grid2">
          <section className="ok-card">
            <Head
              icon="object.connector"
              tone="brand"
              title="Connected apps by account"
              tools={<Btn as={Link} to="/workspace-activity" kind="text" size="sm" iconEnd="ui.next">Workspace</Btn>}
            />
            {appsLoading ? (
              <Skeleton kind="row" n={3} />
            ) : appItems.length === 0 ? (
              <Empty icon="object.connector" text="No connected apps synced yet. Open Workspace activity to sync." />
            ) : (
              <div className="ov-chart-arc">
                <div className="ov-chart-ring">
                  <Doughnut data={arc(appItems)} options={arcOptions} aria-label="Connected apps per account" role="img" />
                </div>
                <Legend items={appItems} />
              </div>
            )}
          </section>
          <section className="ok-card">
            <Head icon="ui.trend-up" tone="brand" title="Top connected apps" />
            {appsLoading ? (
              <Skeleton kind="row" n={3} />
            ) : top.length === 0 ? (
              <Empty icon="object.connector" text="No connected apps synced yet." />
            ) : (
              <div className="ok-lead">
                {top.map((a, i) => (
                  <div key={a.name} className="ok-lrow">
                    <span className="rk">{i + 1}</span>
                    <ChipIcon icon="object.connector" tone="brand" />
                    <span className="ok-ell">{a.name}</span>
                    <span className="ok-bar plain" aria-hidden="true">
                      <span className="val" style={{ width: `${Math.max(2, Math.round((a.count / topMax) * 100))}%` }} />
                    </span>
                    <span className="v ok-num">{a.count}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
