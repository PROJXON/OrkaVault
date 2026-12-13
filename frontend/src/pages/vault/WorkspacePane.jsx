import React, { useEffect, useState } from "react";
import {
  Btn, ChipIcon, Empty, Facts, Health, Heart, IconBtn, Loader, Menu, Status, TabPanel, Tabs,
} from "../../components/kit";
import Pane from "./Pane";
import RevealPassword from "../../components/RevealPassword";
import RevealOtp from "../../components/RevealOtp";
import CustomFieldRow from "../../components/CustomFieldRow";
import AdminQrModal from "../../components/AdminQrModal";
import { AccessHistoryList } from "../../components/AccessHistoryModal";
import { entryTypeInfo, isNote } from "../../lib/entryTypes";
import {
  entryIcon, entryTone, formatDate, formatPlatformType, formatRefreshCycle, getGrantExpirationInfo,
  hasDirectAccess, hasSufficientClearance,
} from "./vaultUtils";

/*
 * Workspace pane (plan Phase 8 §3): the selected entry, preview first.
 * Tabs: Access (reveal / request, opens first for every role, Phase 11e) ·
 * Overview (facts) · Activity (ADMIN, the old Access History list inline). The foot holds the ONE filled action:
 * Reveal with live access, Request access without it, nothing otherwise.
 *
 * R14: the reveal/request logic is the pre-V2 Vault.jsx's, moved here
 * as-is. Every secret (password, OTP, admin QR, custom fields) sits in the
 * Access tab inside ONE `.vault-protected` container that carries the
 * shared reveal session's containerRef, so click-outside auto-hide covers
 * all of them, and leaving the tab (a click outside it) hides them too.
 * That's why custom field values live under Access, not Overview.
 */
export default function WorkspacePane({
  size,
  onSize,
  active,
  user,
  loading,
  vaultEmpty,
  selected,
  collection,
  access,
  favorites,
  onToggleFavorite,
  reveal,
  onGrantExpired,
  onGrantRevealed,
  onRequestAccess,
  onRequestRenewal,
  onEdit,
  onDelete,
  onForceRotate,
  onClose,
  onAdd,
  onToggleDash,
}) {
  const [tab, setTab] = useState("access");
  const [copied, setCopied] = useState(false);
  const isAdmin = user.role === "ADMIN";

  useEffect(() => {
    setTab("access");
    setCopied(false);
  }, [selected?.id]);

  const dashToggle = <IconBtn icon="ui.dashboard" size="sm" className="dash-toggle" label="Dashboard" onClick={onToggleDash} />;

  if (!selected) {
    let body;
    if (loading) body = <Loader lg label="Loading the vault" className="ov-center" />;
    else if (vaultEmpty)
      body = (
        <Empty
          icon="ui.catalog"
          text={isAdmin ? "Your first vault entry opens here." : "Nothing in the vault yet."}
          action={isAdmin ? { label: "Add entry", icon: "ui.add", onClick: onAdd } : undefined}
        />
      );
    else body = <Empty icon="ui.view" text="Pick an entry to see it here." />;
    return (
      <Pane id="work" icon="ui.edit" size={size} onSize={onSize} active={active} tools={dashToggle}>
        {body}
      </Pane>
    );
  }

  const note = isNote(selected);
  const typeInfo = entryTypeInfo(selected.entryType);
  const fav = favorites.includes(selected.id);
  const clearanceOk = hasSufficientClearance(user, selected);
  const direct = hasDirectAccess(user, selected);
  const canReveal = clearanceOk && (direct || selected.hasGrant);
  const canRequest = clearanceOk && !direct && !selected.hasGrant && access.key !== "pending";

  const copyUsername = async () => {
    try {
      await navigator.clipboard.writeText(selected.username);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      console.error("Failed to copy username to clipboard");
    }
  };

  const menuItems = isAdmin
    ? [
        { label: "Access history", icon: "ui.history", onSelect: () => setTab("activity") },
        ...(!note ? [{ label: "Force rotation", icon: "ui.sync", onSelect: () => onForceRotate(selected.id) }] : []),
        "-",
        { label: "Delete…", icon: "ui.trash", danger: true, onSelect: () => onDelete(selected.id) },
      ]
    : null;

  const tools = (
    <>
      {dashToggle}
      <Heart on={fav} label={`Favorite ${selected.name}`} onChange={() => onToggleFavorite(selected.id)} />
      {isAdmin && <IconBtn icon="ui.edit" size="sm" label="Edit entry" onClick={onEdit} />}
      {menuItems && (
        <Menu label="Entry actions" trigger={(p) => <IconBtn icon="ui.more" size="sm" label="More actions" {...p} />} items={menuItems} />
      )}
      <IconBtn icon="ui.close" size="sm" label="Close entry" onClick={onClose} />
    </>
  );

  const tabs = [
    { value: "access", label: "Access", icon: "ui.key", count: selected.customFields?.length || undefined },
    { value: "overview", label: "Overview", icon: "ui.view" },
    ...(isAdmin ? [{ value: "activity", label: "Activity", icon: "ui.activity" }] : []),
  ];

  // ── Overview ──────────────────────────────────────────────────────────
  const grantInfo = selected.grantExpiresAt && !direct ? getGrantExpirationInfo(selected.grantExpiresAt) : null;
  const facts = [
    ...(!note
      ? [{
          icon: "ui.profile",
          label: "Username",
          value: (
            <button type="button" className="ov-copyline" onClick={copyUsername} data-tip="Click to copy" aria-label={`Copy username ${selected.username}`}>
              <span className="ok-ell">{selected.username}</span>
              {copied ? <span className="ov-copied">Copied</span> : <ChipIcon icon="ui.copy" />}
            </button>
          ),
        }]
      : []),
    { icon: "field.f-choice", label: "Platform", value: formatPlatformType(selected.platformType) },
    {
      icon: "ui.folder-open",
      label: "Collection",
      value: collection ? (
        <span>
          {collection.name}
          <span className="ov-sub">
            {" · Managers: "}
            {collection.managers?.length ? collection.managers.map((m) => m.name).join(", ") : "none assigned"}
          </span>
        </span>
      ) : (
        <span className="ov-sub">Not in a collection</span>
      ),
    },
    ...(selected.ownerName ? [{ icon: "ui.owner", label: "Owner", value: selected.ownerName }] : []),
    { icon: "progress.shield", label: "Clearance", value: selected.requiredClearance || <span className="ov-sub">No requirement</span> },
    ...(!note
      ? [
          { icon: "ui.sync", label: "Rotation", value: formatRefreshCycle(selected.refreshCycle) },
          { icon: "object.deadline", label: "Rotation due", value: formatDate(selected.nextRotationDue) },
        ]
      : []),
    { icon: "ui.calendar", label: "Added", value: formatDate(selected.createdAt) },
    ...(grantInfo && !grantInfo.expired
      ? [{ icon: "ui.timer", label: "Your access", value: selected.grantFirstRevealedAt ? grantInfo.text : `View within ${grantInfo.text.replace(" remaining", "")}` }]
      : []),
  ];

  const overview = (
    <div className="ok-stack">
      <div className="ok-row-flex">
        <ChipIcon icon={entryIcon(selected)} tone={entryTone(selected)} size="lg" />
        <div className="ok-grow">
          <h3 className="ok-h2 ok-ell">{selected.name}</h3>
          <span className="ov-sub">{typeInfo.label}</span>
        </div>
      </div>
      <div className="ok-row-flex">
        <Status kind={access.kind} label={access.label} />
        <span className="ok-grow" />
        {!note && <Health value={selected.healthScore} />}
      </div>
      <Facts rows={facts} />
      {selected.notes && <p className="ov-notes">{selected.notes}</p>}
      {selected.customFields?.length > 0 && (
        <p className="ov-sub">
          {selected.customFields.length} custom field{selected.customFields.length === 1 ? "" : "s"} (
          {selected.customFields.map((f) => f.label).join(", ")}): open <b>Access</b> to view.
        </p>
      )}
    </div>
  );

  // ── Access (secrets) ──────────────────────────────────────────────────
  const accessPanel = (
    <div
      ref={reveal.containerRef}
      className="vault-protected ok-stack"
      onContextMenu={(e) => e.preventDefault()}
      onCopy={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      {!clearanceOk ? (
        <Empty icon="ui.lock" text="Your clearance level is insufficient for this account." />
      ) : !direct && !selected.hasGrant ? (
        <Empty
          icon="ui.lock"
          text={access.key === "pending" ? "Your request is waiting for approval." : "You don’t have access to this entry yet. Request it below."}
        />
      ) : (
        <>
          <div className="ov-secret-line">
            <span className="ok-kicker">{typeInfo.secretLabel}</span>
            <RevealPassword
              key={`pw-${selected.id}`}
              accountId={selected.id}
              reveal={reveal}
              entryType={selected.entryType}
              isAdmin={direct}
              onRequestAccess={() => onRequestAccess(selected)}
              onGrantExpired={() => onGrantExpired(selected.id)}
              onRevealed={(grantExpiresAt) => onGrantRevealed(selected.id, grantExpiresAt)}
            />
          </div>
          {selected.hasTotpQr && (
            <div className="ov-secret-line">
              <span className="ok-kicker">One-time code</span>
              <RevealOtp
                key={`otp-${selected.id}`}
                accountId={selected.id}
                isAdmin={direct}
                onGrantExpired={() => onGrantExpired(selected.id)}
                onRevealed={(grantExpiresAt) => onGrantRevealed(selected.id, grantExpiresAt)}
              />
              {isAdmin && <AdminQrModal key={`qr-${selected.id}`} accountId={selected.id} />}
            </div>
          )}

          {selected.grantExpiresAt && !direct && (() => {
            const info = getGrantExpirationInfo(selected.grantExpiresAt);
            if (!info || info.expired) return null;

            // Before the first reveal, grantExpiresAt is the 24h
            // "must view by" deadline (see services/staleApprovals.ts)
            // rather than the real access window, so the wording
            // and the renewal action (nothing to renew yet) differ.
            const notYetViewed = !selected.grantFirstRevealedAt;
            const isExpiringSoon = !notYetViewed && info.msRemaining <= 2 * 60 * 60 * 1000; // 2 hours

            return (
              <div className="ov-note tone-warning ov-grant">
                <span className="ov-note-h">
                  {notYetViewed ? "View before it expires: " : "Temporary access: "}{info.text}
                </span>
                {isExpiringSoon && (
                  <Btn kind="tonal" size="sm" icon="ui.sync" onClick={() => onRequestRenewal(selected.id)}>
                    Request renewal
                  </Btn>
                )}
              </div>
            );
          })()}
        </>
      )}

      {selected.customFields?.length > 0 && (
        <div className="ov-cf">
          <span className="ok-kicker">Custom fields</span>
          {selected.customFields.map((field) => (
            <CustomFieldRow
              key={field.id}
              field={field}
              reveal={reveal}
              disabled={!canReveal}
              disabledReason={!clearanceOk ? "Your clearance level is insufficient for this account." : "Request access to view this field."}
            />
          ))}
        </div>
      )}
    </div>
  );

  // ── Foot: the one filled action ───────────────────────────────────────
  let foot;
  if (canReveal) {
    foot = (
      <Btn
        kind="filled"
        icon="ui.view"
        loading={reveal.loading}
        onClick={() => {
          setTab("access");
          reveal.show("password");
        }}
      >
        Reveal {typeInfo.secretLabel.toLowerCase()}
      </Btn>
    );
  } else if (canRequest) {
    foot = (
      <Btn kind="filled" icon="ui.key" onClick={() => onRequestAccess(selected)}>
        Request access
      </Btn>
    );
  } else {
    foot = <Status kind={access.kind} label={access.label} />;
  }

  return (
    <Pane
      id="work"
      icon={entryIcon(selected)}
      title={selected.name}
      size={size}
      onSize={onSize}
      active={active}
      tools={tools}
      toolbar={<Tabs idBase="vault-entry" label="Entry views" items={tabs} value={tab} onChange={setTab} />}
      foot={foot}
    >
      {tab === "overview" && <TabPanel idBase="vault-entry" value="overview">{overview}</TabPanel>}
      {tab === "access" && <TabPanel idBase="vault-entry" value="access">{accessPanel}</TabPanel>}
      {tab === "activity" && isAdmin && (
        <TabPanel idBase="vault-entry" value="activity">
          <AccessHistoryList accountId={selected.id} />
        </TabPanel>
      )}
    </Pane>
  );
}
