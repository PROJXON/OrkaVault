import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import api from "../../lib/api";
import { useAuth } from "../../lib/authContext";
import useAccountReveal from "../../lib/useAccountReveal";
import { isNote } from "../../lib/entryTypes";
import { Icon, useConfirm, usePop } from "../../components/kit";
import { useCrumbTail } from "../../components/shell/crumbs";
import RequestModal from "../../components/RequestModal";
import AddEntryModal from "../../components/AddEntryModal";
import EditEntryModal from "../../components/EditEntryModal";
import BulkImportModal from "../../components/BulkImportModal";
import QrPendingModal from "../../components/QrPendingModal";
import CatalogPane from "./CatalogPane";
import WorkspacePane from "./WorkspacePane";
import DashboardPane from "./DashboardPane";
import { PANE_NAMES, usePaneSizes } from "./Pane";
import { accessState, hasDirectAccess } from "./vaultUtils";

/*
 * /vault (plan Phase 8): the OrkaMaster Catalog screen. Three floating
 * panes (DS `.workspace` > `.pane`), sized by the head control and
 * remembered per browser. At ≤ 1060 px of work area the Dashboard becomes a
 * slide-over opened from the Workspace head; at ≤ 660 px the panes sit
 * behind tabs (the DS's own container queries, orka-v2.css §4).
 *
 * This file owns the data and every API call; the panes only render.
 * Reveal / request / grant handling is the pre-V2 Vault.jsx logic, moved
 * here unchanged (R14).
 */
const PANE_ICONS = { catalog: "ui.catalog", work: "ui.edit", dash: "ui.dashboard" };

export default function VaultPage() {
  const { user } = useAuth();
  const confirm = useConfirm();
  const pop = usePop();
  const [searchParams, setSearchParams] = useSearchParams();
  const [accounts, setAccounts] = useState([]);
  const [search, setSearch] = useState(searchParams.get("q") || "");
  const [loading, setLoading] = useState(true);
  const [requestModal, setRequestModal] = useState({ isOpen: false, account: null, prefill: null });
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [qrPendingOpen, setQrPendingOpen] = useState(false);
  const [editModal, setEditModal] = useState({ isOpen: false, account: null });
  const [favorites, setFavorites] = useState(user?.favorites || []);
  const [collections, setCollections] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [myRequests, setMyRequests] = useState([]);
  const [activePane, setActivePane] = useState("catalog");
  const [dashOpen, setDashOpen] = useState(false);
  const [syncingWorkspace, setSyncingWorkspace] = useState(false);
  const [sizes, setSize] = usePaneSizes();

  const selectAccount = (id) => {
    setSelectedId(id);
    setActivePane("work");
    setDashOpen(false);
  };

  useEffect(() => {
    setSearch(searchParams.get("q") || "");
  }, [searchParams]);

  const updateSearch = (value) => {
    setSearch(value);
    setSearchParams(value ? { q: value } : {}, { replace: true });
  };

  // ── Data ──────────────────────────────────────────────────────────────
  const fetchAccounts = async () => {
    try {
      const [{ data: accountsData }, { data: collectionsData }] = await Promise.all([
        api.get("/accounts"),
        api.get("/collections"),
      ]);
      setAccounts(accountsData);
      setCollections(collectionsData);
    } catch (e) {
      console.error("Failed to load vault data");
    } finally {
      setLoading(false);
    }
  };

  const fetchMyRequests = async () => {
    try {
      const { data } = await api.get("/requests?type=my");
      setMyRequests(data);
    } catch (e) {
      console.error("Failed to load my requests");
    }
  };

  useEffect(() => {
    fetchAccounts();
    fetchMyRequests();
  }, []);

  // Re-render every second so the grant countdowns (computed from
  // Date.now() at render time) visibly tick rather than sitting stale.
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);

  // Deep link from elsewhere in the app (e.g. Collections Management)
  // straight to one entry: /vault?select=<accountId>.
  useEffect(() => {
    const wantedId = searchParams.get("select");
    if (!wantedId || loading) return;
    if (accounts.some((a) => a.id === wantedId)) {
      selectAccount(wantedId);
    }
    const next = new URLSearchParams(searchParams);
    next.delete("select");
    setSearchParams(next, { replace: true });
  }, [searchParams, accounts, loading]);

  // The sidebar's Add button: /vault?add=1 opens the add form. ADMIN only,
  // like the catalog's own Add button (POST /api/accounts enforces it).
  useEffect(() => {
    if (searchParams.get("add") !== "1") return;
    if (user.role === "ADMIN") setAddModalOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete("add");
    setSearchParams(next, { replace: true });
  }, [searchParams, user.role]);

  // ── Actions ───────────────────────────────────────────────────────────
  const handleToggleFavorite = async (id) => {
    try {
      if (favorites.includes(id)) {
        await api.delete(`/users/me/favorites/${id}`);
        setFavorites((f) => f.filter((x) => x !== id));
      } else {
        await api.post(`/users/me/favorites/${id}`);
        setFavorites((f) => [...f, id]);
      }
    } catch (e) {
      pop("Couldn’t update favorites", { kind: "failed" });
    }
  };

  const handleDeleteAccount = async (id) => {
    const target = accounts.find((a) => a.id === id);
    if (!(await confirm({ verb: "Delete", object: target?.name || "this account", text: "It is removed from the vault completely. This can’t be undone." }))) return;
    try {
      await api.delete(`/accounts/${id}`);
      if (selectedId === id) setSelectedId(null);
      pop("Deleted");
      fetchAccounts();
    } catch (e) {
      pop("Couldn’t delete the entry", { kind: "failed" });
    }
  };

  // Resolves true on success so the catalog can close its confirm.
  const handleBulkDelete = async (ids) => {
    try {
      await api.post("/accounts/bulk-delete", { accountIds: ids });
      if (ids.includes(selectedId)) setSelectedId(null);
      pop(`Deleted ${ids.length} entr${ids.length === 1 ? "y" : "ies"}`);
      fetchAccounts();
      return true;
    } catch (e) {
      pop(e.response?.data?.error || "Couldn’t delete the selected entries", { kind: "failed" });
      return false;
    }
  };

  const handleSyncWorkspaceAccounts = async () => {
    setSyncingWorkspace(true);
    try {
      const { data } = await api.post("/accounts/sync-workspace");
      pop(`Workspace sync: ${data.created} new, ${data.skipped} already in the vault`, { kind: "info", ms: 3500 });
      fetchAccounts();
    } catch (e) {
      pop(e.response?.data?.error || "Workspace sync failed", { kind: "failed" });
    } finally {
      setSyncingWorkspace(false);
    }
  };

  const handleForceRotate = async (id) => {
    const account = accounts.find((a) => a.id === id);
    const ownerLabel = account?.ownerName || account?.ownerEmail || "the owner";
    if (
      !(await confirm({
        verb: "Force rotation of",
        action: "Force rotation",
        object: account?.name || "this account",
        icon: "ui.sync",
        keepLabel: "Cancel",
        text: `The password must be changed, and ${ownerLabel} is alerted.`,
      }))
    )
      return;
    try {
      await api.post(`/accounts/${id}/force-rotate`);
      pop(`Rotation forced; ${ownerLabel} notified`);
      fetchAccounts();
    } catch (e) {
      pop("Couldn’t force the rotation", { kind: "failed" });
    }
  };

  const handleGrantExpired = (accountId) => {
    setAccounts((prev) => prev.map((a) => (a.id === accountId ? { ...a, hasGrant: false } : a)));
  };

  // A fresh reveal always returns the up-to-date expiresAt (the real access
  // window for this accessType, replacing the pre-reveal 24h "must view by"
  // deadline — see backend/src/services/accessRequests.ts + routes/accounts.ts)
  // and marks the grant as revealed. The accounts list was fetched before this
  // reveal happened, so it needs to be told about both directly, or the
  // Temporary Access countdown/wording goes stale until a full refetch.
  const handleGrantRevealed = (accountId, grantExpiresAt) => {
    setAccounts((prev) =>
      prev.map((a) =>
        a.id === accountId
          ? { ...a, grantExpiresAt: grantExpiresAt || null, grantFirstRevealedAt: a.grantFirstRevealedAt || new Date().toISOString() }
          : a,
      ),
    );
  };

  const handleRequestRenewal = async (accountId) => {
    const account = accounts.find((a) => a.id === accountId);
    if (!account) return;
    try {
      const { data } = await api.get(`/requests/last-approved/${accountId}`);
      setRequestModal({
        isOpen: true,
        account,
        prefill: data ? {
          requestType: data.requestType,
          reason: data.reason,
          deviceName: data.deviceName || "",
          location: data.location || "",
          internationalAccessRequested: data.internationalAccessRequested || false,
        } : null
      });
    } catch (e) {
      console.error("Failed to fetch renewal details", e);
      setRequestModal({ isOpen: true, account, prefill: null });
    }
  };

  // ── Derived ───────────────────────────────────────────────────────────
  const accountsById = useMemo(() => Object.fromEntries(accounts.map((a) => [a.id, a])), [accounts]);
  const collectionsById = useMemo(() => Object.fromEntries(collections.map((c) => [c.id, c])), [collections]);
  // My newest request per entry (the list comes newest first).
  const latestRequest = useMemo(() => {
    const m = {};
    myRequests.forEach((r) => {
      const id = r.account?.id || r.accountId;
      if (id && !m[id]) m[id] = r;
    });
    return m;
  }, [myRequests]);
  const accessOf = useCallback((a) => accessState(user, a, latestRequest[a.id]), [user, latestRequest]);

  const qrPendingAccounts = accounts.filter(
    (a) => !isNote(a) && a.platformType === "GOOGLE_WORKSPACE" && !a.isGoogleSSO && !a.hasTotpQr
  );
  const myActiveGrants = accounts.filter((a) => a.hasGrant && !hasDirectAccess(user, a)).length;

  const selected = accountsById[selectedId] || null;
  // Path pill: "Vault / <entry name>" while an entry is open (Phase 7).
  useCrumbTail(selected?.name);

  // One reveal session for the selected entry, shared by the password pill
  // and its custom field rows (one reveal call, one single-view window).
  const selectedReveal = useAccountReveal(selectedId, {
    onGrantExpired: () => handleGrantExpired(selectedId),
    onRevealed: (grantExpiresAt) => handleGrantRevealed(selectedId, grantExpiresAt),
  });

  useEffect(() => {
    if (selectedId && !accounts.some((a) => a.id === selectedId) && !loading) {
      setSelectedId(null);
    }
  }, [accounts, selectedId, loading]);

  const isAdmin = user.role === "ADMIN";
  const toggleDash = () => {
    if (sizes.dash === "rail") setSize("dash", "open");
    setDashOpen((o) => !o);
  };

  return (
    // Fills the shell's work area (Phase 7): `ov-pane-page` makes the shell
    // drop its page padding and fade here (orkavault.css).
    <div className="ov-pane-page h-full flex flex-col">
      <div className="pane-tabs" role="tablist" aria-label="Vault panes">
        {["catalog", "work", "dash"].map((k) => (
          <button key={k} type="button" role="tab" aria-selected={activePane === k} onClick={() => setActivePane(k)}>
            <Icon name={PANE_ICONS[k]} size={14} />
            {PANE_NAMES[k]}
          </button>
        ))}
      </div>
      <div className={`workspace ${dashOpen ? "dash-open" : ""}`}>
        <CatalogPane
          size={sizes.catalog}
          onSize={setSize}
          active={activePane === "catalog"}
          user={user}
          accounts={accounts}
          loading={loading}
          collections={collections}
          favorites={favorites}
          onToggleFavorite={handleToggleFavorite}
          accessOf={accessOf}
          selectedId={selectedId}
          onSelect={selectAccount}
          search={search}
          onSearch={updateSearch}
          qrPendingCount={isAdmin ? qrPendingAccounts.length : 0}
          onOpenQrPending={() => setQrPendingOpen(true)}
          onAdd={() => setAddModalOpen(true)}
          onBulkImport={() => setBulkImportOpen(true)}
          onSyncWorkspace={handleSyncWorkspaceAccounts}
          syncing={syncingWorkspace}
          onBulkDelete={handleBulkDelete}
        />
        <WorkspacePane
          size={sizes.work}
          onSize={setSize}
          active={activePane === "work"}
          user={user}
          loading={loading}
          vaultEmpty={!loading && accounts.length === 0}
          selected={selected}
          collection={selected?.collectionId ? collectionsById[selected.collectionId] : null}
          access={selected ? accessOf(selected) : null}
          favorites={favorites}
          onToggleFavorite={handleToggleFavorite}
          reveal={selectedReveal}
          onGrantExpired={handleGrantExpired}
          onGrantRevealed={handleGrantRevealed}
          onRequestAccess={(account) => setRequestModal({ isOpen: true, account, prefill: null })}
          onRequestRenewal={handleRequestRenewal}
          onEdit={() => setEditModal({ isOpen: true, account: selected })}
          onDelete={handleDeleteAccount}
          onForceRotate={handleForceRotate}
          onClose={() => {
            setSelectedId(null);
            setActivePane("catalog");
          }}
          onAdd={() => setAddModalOpen(true)}
          onToggleDash={toggleDash}
        />
        <DashboardPane
          size={sizes.dash}
          onSize={setSize}
          onCollapse={dashOpen ? () => setDashOpen(false) : undefined}
          active={activePane === "dash"}
          loading={loading}
          accounts={accounts}
          favorites={favorites}
          myRequests={myRequests}
          accountsById={accountsById}
          myActiveGrants={myActiveGrants}
          onSelect={selectAccount}
        />
      </div>

      <RequestModal
        isOpen={requestModal.isOpen}
        account={requestModal.account}
        prefill={requestModal.prefill}
        onClose={() => setRequestModal({ isOpen: false, account: null, prefill: null })}
        onSuccess={() => {
          pop("Request sent");
          fetchAccounts();
          fetchMyRequests();
        }}
      />
      <AddEntryModal
        isOpen={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onSuccess={() => {
          pop(isAdmin ? "Added to the vault" : "Sent to QA");
          fetchAccounts();
        }}
        collections={collections}
      />
      <BulkImportModal isOpen={bulkImportOpen} onClose={() => setBulkImportOpen(false)} onSuccess={fetchAccounts} />
      <QrPendingModal
        isOpen={qrPendingOpen}
        onClose={() => setQrPendingOpen(false)}
        accounts={qrPendingAccounts}
        onSuccess={fetchAccounts}
      />
      <EditEntryModal
        isOpen={editModal.isOpen}
        account={editModal.account}
        onClose={() => setEditModal({ isOpen: false, account: null })}
        onSuccess={() => {
          pop("Saved");
          fetchAccounts();
        }}
        collections={collections}
      />
    </div>
  );
}
