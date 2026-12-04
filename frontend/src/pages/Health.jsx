import React, { useState, useEffect } from "react";
import api from "../lib/api";
import HealthPill from "../components/HealthPill";
import { isNote } from "../lib/entryTypes";
import { vaultHealth } from "../lib/vaultHealth";
import { Chips, Dial, Empty, ErrorState, Head, Health as HealthRing, IconBtn, Skeleton, StatTile, StatTiles, Table, usePop } from "../components/kit";

/*
 * Health (Phase 10, ADMIN). This page owns the headline number, so the
 * Vault health dial sits top right (V2 "and on the page that owns it"),
 * computed by the same helper as the Vault and Home (lib/vaultHealth.js,
 * R6). Then the entries table, filterable by label, weakest first.
 */

const formatLastChanged = (acc) => {
  const date = acc.lastUpdatedAt || acc.createdAt;
  if (!date) return "–";
  return new Date(date).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
};

const LABELS = [
  { value: "WEAK", label: "Weak", icon: "status.broken", tone: "error" },
  { value: "MEDIUM", label: "Medium", icon: "status.attention", tone: "warning" },
  { value: "STRONG", label: "Strong", icon: "status.done", tone: "success" },
];

export default function Health() {
  const pop = usePop();
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [checking, setChecking] = useState(null);
  const [labels, setLabels] = useState([]);

  const fetchScores = async () => {
    setLoadError(false);
    try {
      const { data } = await api.get("/health/scores");
      setAccounts(data);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchScores();
  }, []);

  const handleRecheck = async (acc) => {
    setChecking(acc.id);
    try {
      await api.post(`/health/check/${acc.id}`);
      await fetchScores();
      pop(`${acc.name} re-scored`);
    } catch (e) {
      pop(e.response?.data?.error || "Failed to re-score password", { kind: "failed" });
    } finally {
      setChecking(null);
    }
  };

  const scored = accounts.filter((a) => !isNote(a));
  const count = (l) => scored.filter((a) => a.healthLabel === l).length;
  const shown = (labels.length ? scored.filter((a) => labels.includes(a.healthLabel)) : scored)
    .slice()
    .sort((a, b) => a.healthScore - b.healthScore);

  const cols = [
    { key: "name", label: "Entry", render: (a) => <span className="ov-cell-main">{a.name}</span> },
    { key: "username", label: "Username", render: (a) => a.username || <span className="ov-sub">–</span> },
    { key: "healthScore", label: "Score", num: true, render: (a) => <HealthRing value={a.healthScore} variant="bar" /> },
    { key: "healthLabel", label: "Status", render: (a) => <HealthPill label={a.healthLabel} /> },
    {
      key: "lastChanged",
      label: "Last changed",
      sortValue: (a) => new Date(a.lastUpdatedAt || a.createdAt || 0).getTime(),
      render: formatLastChanged,
    },
    {
      key: "actions",
      label: <span className="ok-sr">Actions</span>,
      sortable: false,
      num: true,
      render: (a) => (
        <IconBtn
          icon="ui.sync"
          size="sm"
          label={`Re-evaluate ${a.name}`}
          tip="Re-evaluate"
          disabled={checking === a.id}
          aria-busy={checking === a.id || undefined}
          onClick={() => handleRecheck(a)}
        />
      ),
    },
  ];

  return (
    <div className="page ov-mpage">
      <div className="page-inner">
        {loading ? (
          <>
            <Skeleton kind="stat" n={3} />
            <section className="ok-card">
              <Skeleton kind="row" n={6} />
            </section>
          </>
        ) : loadError ? (
          <section className="ok-card">
            <ErrorState text="Couldn't load health scores." onRetry={fetchScores} />
          </section>
        ) : (
          <>
            <div className="ov-health-top">
              <StatTiles className="ok-grow">
                <StatTile label="Weak" icon="status.broken" value={String(count("WEAK"))} />
                <StatTile label="Medium" icon="status.attention" value={String(count("MEDIUM"))} />
                <StatTile label="Strong" icon="status.done" value={String(count("STRONG"))} />
              </StatTiles>
              <section className="ok-card ov-health-dial">
                <Dial value={vaultHealth(accounts)} label="Vault health" size={132} />
              </section>
            </div>

            <section className="ok-card">
              <Head
                icon="progress.shield"
                tone="success"
                title="Entries"
                tools={
                  <Chips
                    items={LABELS.map((l) => ({ ...l, n: count(l.value) }))}
                    selected={labels}
                    onToggle={(v) => setLabels((s) => (s.includes(v) ? s.filter((x) => x !== v) : [...s, v]))}
                  />
                }
              />
              <Table
                caption="Password health by entry, weakest first"
                cols={cols}
                rows={shown}
                n={25}
                empty={<Empty icon="progress.shield" text={labels.length ? "No entries with this status." : "No entries to score yet."} />}
              />
            </section>
          </>
        )}
      </div>
    </div>
  );
}
