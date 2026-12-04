import React, { useState, useEffect } from "react";
import api from "../lib/api";
import { useAuth } from "../lib/authContext";
import RevealPassword from "../components/RevealPassword";
import RevealOtp from "../components/RevealOtp";
import HealthPill from "../components/HealthPill";
import { meetsClearance } from "../lib/clearance";
import { isNote } from "../lib/entryTypes";
import { entryIcon, entryTone, formatPlatformType } from "./vault/vaultUtils";
import { ChipIcon, Empty, ErrorState, FilterBar, Head, Health, Skeleton, Table, Tag } from "../components/kit";

/*
 * My collections (Phase 10, MANAGER). Page app: collection chips with counts
 * in the filter bar, then one table of the entries in the collections this
 * manager runs. The reveal cell is unchanged (R14): same RevealPassword /
 * RevealOtp, same clearance check, same copy/drag/context-menu guards and
 * vault-protected print redaction. The server checks scope on every reveal.
 */

export default function ManagerCollections() {
  const { user } = useAuth();
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [selected, setSelected] = useState([]); // collection ids; empty = all

  const managed = user?.managedCollections || [];

  const fetchAccounts = async () => {
    setLoadError(false);
    setLoading(true);
    try {
      const { data } = await api.get("/accounts");
      const managedIds = managed.map((c) => c.id);
      setAccounts(data.filter((a) => managedIds.includes(a.collectionId)));
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (managed.length > 0) fetchAccounts();
    else setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  if (managed.length === 0) {
    return (
      <div className="page ov-mpage">
        <div className="page-inner">
          <section className="ok-card">
            <Empty icon="ui.folder-open" text="You don't manage any collections yet. An admin assigns them." />
          </section>
        </div>
      </div>
    );
  }

  const shown = selected.length ? accounts.filter((a) => selected.includes(a.collectionId)) : accounts;
  const collName = (id) => managed.find((c) => c.id === id)?.name;

  const cols = [
    {
      key: "name",
      label: "Entry",
      render: (a) => (
        <span className="ok-row-flex">
          <ChipIcon icon={entryIcon(a)} tone={entryTone(a)} />
          <span className="ov-mini-txt">
            <span className="ov-cell-main">{a.name}</span>
            <span className="ov-cell-sub">{collName(a.collectionId)}</span>
          </span>
        </span>
      ),
    },
    { key: "username", label: "Username", render: (a) => a.username || <span className="ov-sub">–</span> },
    { key: "platformType", label: "Platform", render: (a) => <Tag>{formatPlatformType(a.platformType)}</Tag> },
    {
      key: "healthScore",
      label: "Health",
      num: true,
      render: (a) =>
        isNote(a) ? null : typeof a.healthScore === "number" ? <Health value={a.healthScore} /> : <HealthPill label={a.healthLabel} />,
    },
    {
      key: "secret",
      label: "Password",
      sortable: false,
      num: true,
      render: (account) => (
        <span
          className="vault-protected ov-row-actions"
          onContextMenu={(e) => e.preventDefault()}
          onCopy={(e) => e.preventDefault()}
          onDragStart={(e) => e.preventDefault()}
        >
          {meetsClearance(user.clearanceLevel, account.requiredClearance) ? (
            <>
              {account.hasTotpQr && (
                <RevealOtp
                  accountId={account.id}
                  isAdmin={true} // Managers always have access to their managed collections
                />
              )}
              <RevealPassword
                accountId={account.id}
                isAdmin={true} // Managers always have access to their managed collections
              />
            </>
          ) : (
            <Tag icon="ui.lock" tone="neutral">
              <span data-tip="Your clearance level is too low for this entry.">Insufficient clearance</span>
            </Tag>
          )}
        </span>
      ),
    },
  ];

  return (
    <div className="page ov-mpage">
      <div className="page-inner">
        {managed.length > 1 && (
          <FilterBar
            chips={{
              items: managed.map((c) => ({
                value: c.id,
                label: c.name,
                icon: "ui.folder-open",
                n: accounts.filter((a) => a.collectionId === c.id).length,
              })),
              selected,
              onToggle: (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])),
            }}
          />
        )}

        <section className="ok-card">
          <Head icon="ui.folder-open" tone="brand" title="My collections" tools={<span className="ov-sub ok-num">{shown.length}</span>} />
          {loading ? (
            <Skeleton kind="row" n={5} />
          ) : loadError ? (
            <ErrorState text="Couldn't load your entries." onRetry={fetchAccounts} />
          ) : (
            <Table
              caption="Entries in the collections you manage"
              cols={cols}
              rows={shown}
              n={25}
              empty={<Empty icon="ui.key" text="No entries in this collection yet." />}
            />
          )}
        </section>
      </div>
    </div>
  );
}
