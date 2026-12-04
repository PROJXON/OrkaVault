import React, { useMemo, useState } from "react";
import {
  Btn, Chips, Confirm, Empty, Field, IconBtn, Icon, Menu, Row, RowList, Seg, SearchBox, ShowAll, Skeleton, Status, Tile,
} from "../../components/kit";
import Pane from "./Pane";
import { isNote } from "../../lib/entryTypes";
import { entryIcon, entryTone, formatPlatformType } from "./vaultUtils";

/*
 * Catalog pane (plan Phase 8 §2): search + Filters (with its count) + the
 * list/grid switch at rest; every filter lives in the Filters panel as
 * chips with counts (zero muted, DS V2-28: Favorites is a filter). Nothing
 * reorders on a heart click (V6): the sorts are A to Z, lowest health and
 * newest; there is no "favorites first".
 */
const SORTS = [
  { value: "az", label: "A to Z" },
  { value: "health", label: "Lowest health" },
  { value: "new", label: "Newest" },
];

const ACCESS_GROUP = {
  have: (st) => st.key === "direct" || st.key === "grant",
  pending: (st) => st.key === "pending",
  none: (st) => st.key === "none" || st.key === "expired" || st.key === "clearance",
};

// Each chip value is "<group>:<value>"; within a group chips OR, across
// groups they AND.
function matchesChip(chip, a, ctx) {
  const [group, value] = chip.split(/:(.*)/s);
  switch (group) {
    case "fav":
      return ctx.favorites.includes(a.id);
    case "acc":
      return ACCESS_GROUP[value]?.(ctx.accessOf(a)) ?? false;
    case "h":
      return !isNote(a) && a.healthLabel === value;
    case "t":
      return (a.entryType || "LOGIN") === value;
    case "p":
      return a.platformType === value;
    case "c":
      return a.collectionId === value;
    default:
      return true;
  }
}

function applyFilters(list, chips, ctx) {
  if (!chips.length) return list;
  const groups = {};
  chips.forEach((c) => {
    const g = c.split(":")[0];
    (groups[g] = groups[g] || []).push(c);
  });
  return list.filter((a) => Object.values(groups).every((cs) => cs.some((c) => matchesChip(c, a, ctx))));
}

export default function CatalogPane({
  size,
  onSize,
  active,
  user,
  accounts,
  loading,
  collections,
  favorites,
  onToggleFavorite,
  accessOf,
  selectedId,
  onSelect,
  search,
  onSearch,
  qrPendingCount,
  onOpenQrPending,
  onAdd,
  onBulkImport,
  onSyncWorkspace,
  syncing,
  onBulkDelete,
}) {
  const isAdmin = user.role === "ADMIN";
  const [chips, setChips] = useState([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sort, setSort] = useState("az");
  const [view, setView] = useState("list");
  const [bulkMode, setBulkMode] = useState(false);
  const [picked, setPicked] = useState(() => new Set());
  const [bulkConfirm, setBulkConfirm] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);

  const ctx = { favorites, accessOf };
  const q = search.trim().toLowerCase();
  const searched = useMemo(
    () => accounts.filter((a) => !q || a.name.toLowerCase().includes(q) || (a.username || "").toLowerCase().includes(q)),
    [accounts, q],
  );
  const shown = useMemo(() => {
    const list = applyFilters(searched, chips, ctx);
    const sorted = [...list];
    if (sort === "health") {
      // Notes have no score: they go last, A to Z.
      sorted.sort((a, b) => (isNote(a) - isNote(b)) || (a.healthScore - b.healthScore) || a.name.localeCompare(b.name));
    } else if (sort === "new") {
      sorted.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    } else {
      sorted.sort((a, b) => a.name.localeCompare(b.name));
    }
    return sorted;
    // favorites only matters while the Favorites chip is on; a heart click
    // then (correctly) removes the row from that filtered view.
  }, [searched, chips, sort, favorites, accessOf]);

  const count = (chip) => searched.filter((a) => matchesChip(chip, a, ctx)).length;
  const toggleChip = (v) => setChips((cur) => (cur.includes(v) ? cur.filter((c) => c !== v) : [...cur, v]));
  const clearFilters = () => {
    setChips([]);
    onSearch("");
  };

  const groups = [
    {
      label: "Show",
      items: [{ value: "fav", label: "Favorites", icon: "ui.heart" }],
    },
    {
      label: "Access",
      items: [
        { value: "acc:have", label: "I have access", icon: "status.done", tone: "success" },
        { value: "acc:pending", label: "Request pending", icon: "status.progress", tone: "brand" },
        { value: "acc:none", label: "No access", icon: "ui.lock" },
      ],
    },
    {
      label: "Health",
      items: [
        { value: "h:WEAK", label: "Weak", tone: "error" },
        { value: "h:MEDIUM", label: "Medium", tone: "warning" },
        { value: "h:STRONG", label: "Strong", tone: "success" },
        { value: "h:SSO", label: "SSO" },
      ],
    },
    {
      label: "Type",
      items: [
        { value: "t:LOGIN", label: "Login", icon: "ui.key" },
        { value: "t:SECURE_NOTE", label: "Secure note", icon: "object.note" },
      ],
    },
    {
      label: "Platform",
      items: [
        { value: "p:GOOGLE_WORKSPACE", label: "Google Workspace" },
        { value: "p:THIRD_PARTY", label: "Third party" },
      ],
    },
    ...(collections.length
      ? [{ label: "Collection", items: collections.map((c) => ({ value: `c:${c.id}`, label: c.name, icon: "ui.folder-open" })) }]
      : []),
  ];
  const labelOf = (v) => groups.flatMap((g) => g.items).find((i) => i.value === v)?.label || v;

  const togglePick = (id) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allPicked = shown.length > 0 && shown.every((a) => picked.has(a.id));
  const endBulk = () => {
    setBulkMode(false);
    setPicked(new Set());
  };
  const runBulkDelete = async () => {
    setBulkBusy(true);
    const ok = await onBulkDelete([...picked]);
    setBulkBusy(false);
    if (ok) {
      setBulkConfirm(false);
      setBulkText("");
      endBulk();
    }
  };

  const tools = isAdmin && (
    <>
      {qrPendingCount > 0 && (
        <IconBtn
          icon="ui.screenshot"
          size="sm"
          className="ov-badged"
          label={`QR codes pending (${qrPendingCount})`}
          onClick={onOpenQrPending}
        >
          <span className="badge-red" aria-hidden="true">{qrPendingCount > 9 ? "9+" : qrPendingCount}</span>
        </IconBtn>
      )}
      <IconBtn icon="ui.add" size="sm" label="Add entry" onClick={onAdd} />
      <Menu
        label="Catalog actions"
        trigger={(p) => <IconBtn icon="ui.more" size="sm" label="More catalog actions" {...p} />}
        items={[
          { label: syncing ? "Syncing Workspace…" : "Sync Workspace accounts", icon: "ui.sync", disabled: syncing, onSelect: onSyncWorkspace },
          { label: "Bulk import (CSV)", icon: "ui.upload", onSelect: onBulkImport },
          "-",
          { label: "Select entries", icon: "ui.check-all", checked: bulkMode, onSelect: () => (bulkMode ? endBulk() : setBulkMode(true)) },
        ]}
      />
    </>
  );

  const toolbar = (
    <>
      <SearchBox placeholder="Search the vault" value={search} onChange={(v) => onSearch(v)} className="ok-grow" />
      <button
        type="button"
        className="ok-btn outlined sm m-filter-btn"
        aria-expanded={filtersOpen}
        onClick={() => setFiltersOpen((o) => !o)}
      >
        <Icon name="ui.filter" size={14} />
        <span>Filters</span>
        {chips.length > 0 && <span className="n">{chips.length}</span>}
      </button>
      <Seg
        iconsOnly
        label="View"
        value={view}
        onChange={setView}
        items={[
          { value: "list", label: "List", icon: "ui.list" },
          { value: "grid", label: "Gallery", icon: "ui.grid" },
        ]}
      />
    </>
  );

  const rowFor = (a) => {
    const st = accessOf(a);
    const fav = favorites.includes(a.id);
    const meta = <span className="ok-ell">{isNote(a) ? "Secure note" : a.username}</span>;
    const pick = bulkMode && (
      <label className="ok-check ov-pick" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <input type="checkbox" checked={picked.has(a.id)} onChange={() => togglePick(a.id)} aria-label={`Select ${a.name}`} />
      </label>
    );
    if (view === "grid") {
      return (
        <Tile
          key={a.id}
          icon={entryIcon(a)}
          tone={entryTone(a)}
          title={a.name}
          className={a.id === selectedId ? "selected" : ""}
          meta={
            <>
              {pick}
              <Status kind={st.kind} label={st.label} iconOnly />
              <span className="ov-tile-meta ok-ell">{formatPlatformType(a.platformType)}</span>
            </>
          }
          health={isNote(a) ? null : a.healthScore}
          fav={fav}
          onFav={() => onToggleFavorite(a.id)}
          onSelect={() => onSelect(a.id)}
        />
      );
    }
    return (
      <Row
        key={a.id}
        icon={entryIcon(a)}
        tone={entryTone(a)}
        title={a.name}
        meta={meta}
        status={st.kind}
        statusLabel={st.label}
        health={isNote(a) ? null : a.healthScore}
        end={pick}
        fav={fav}
        onFav={() => onToggleFavorite(a.id)}
        selected={a.id === selectedId}
        onSelect={() => onSelect(a.id)}
      />
    );
  };

  let body;
  if (loading) body = <Skeleton kind="row" n={6} />;
  else if (!accounts.length)
    body = (
      <Empty
        icon="ui.catalog"
        text={isAdmin ? "Nothing in the vault yet." : "Nothing in the vault yet. Entries appear here once an admin adds them."}
        action={isAdmin ? { label: "Add the first entry", icon: "ui.add", onClick: onAdd } : undefined}
      />
    );
  else if (!shown.length)
    body = (
      <Empty
        icon="ui.filter"
        text={q ? `Nothing matches “${search.trim()}”.` : "Nothing matches these filters."}
        action={{ label: "Clear filters", icon: "ui.close", onClick: clearFilters }}
      />
    );
  else if (view === "grid") body = <div className="ok-gallery"><ShowAll n={24} noun="entries">{shown.map(rowFor)}</ShowAll></div>;
  else body = <RowList label="Vault entries"><ShowAll n={30} noun="entries">{shown.map(rowFor)}</ShowAll></RowList>;

  return (
    <Pane id="catalog" icon="ui.catalog" size={size} onSize={onSize} active={active} tools={tools} toolbar={toolbar}>
      <div className="m-filters" hidden={!filtersOpen}>
        {groups.map((g) => (
          <div key={g.label} className="ov-filter-group">
            <span className="ok-kicker">{g.label}</span>
            <div className="ok-row-flex" style={{ flexWrap: "wrap" }}>
              <Chips items={g.items.map((i) => ({ ...i, n: count(i.value) }))} selected={chips} onToggle={toggleChip} />
            </div>
          </div>
        ))}
        <div className="ov-filter-group">
          <span className="ok-kicker">Sort</span>
          <Seg label="Sort" value={sort} onChange={setSort} items={SORTS} />
        </div>
      </div>
      {!filtersOpen && chips.length > 0 && (
        <div className="ov-pills">
          {chips.map((c) => (
            <span key={c} className="ok-pill-on">
              {labelOf(c)}
              <button type="button" onClick={() => toggleChip(c)} aria-label={`Remove the ${labelOf(c)} filter`}>
                <Icon name="ui.close" size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      {bulkMode && shown.length > 0 && (
        <div className="ov-bulkbar">
          <label className="ok-check">
            <input
              type="checkbox"
              checked={allPicked}
              onChange={() => setPicked(allPicked ? new Set() : new Set(shown.map((a) => a.id)))}
            />
            <span>Select all {shown.length}</span>
          </label>
          <span className="ok-grow" />
          <Btn kind="text" size="sm" onClick={endBulk}>Cancel</Btn>
          <Btn kind="danger" size="sm" icon="ui.trash" disabled={!picked.size} onClick={() => setBulkConfirm(true)}>
            Delete{picked.size ? ` (${picked.size})` : ""}
          </Btn>
        </div>
      )}
      {body}

      <Confirm
        open={bulkConfirm}
        verb={`Delete ${picked.size} vault entr${picked.size === 1 ? "y" : "ies"}`}
        action="Delete"
        text="These entries and their secrets are deleted for good. The deletion is written to the audit log."
        busy={bulkBusy}
        actionDisabled={bulkText.trim().toLowerCase() !== "approve"}
        onCancel={() => {
          setBulkConfirm(false);
          setBulkText("");
        }}
        onConfirm={runBulkDelete}
      >
        <Field label="Type approve to confirm" value={bulkText} onChange={(e) => setBulkText(e.target.value)} placeholder="approve" autoComplete="off" />
      </Confirm>
    </Pane>
  );
}
