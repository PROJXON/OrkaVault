import React from "react";
import { ChipIcon, Dial, Empty, Health, Icon, Skeleton, StatTile, StatTiles, Status } from "../../components/kit";
import Pane from "./Pane";
import { isNote } from "../../lib/entryTypes";
import { rotationDueCount, vaultHealth, weakCount } from "../../lib/vaultHealth";
import { entryIcon, entryTone, formatRequestType, getGrantExpirationInfo } from "./vaultUtils";

/*
 * Dashboard pane (plan Phase 8 §4): the headline dial (Vault health %, R6,
 * from lib/vaultHealth.js so Home shows the same number), three stat tiles
 * we can actually measure, then Favorites and my recent requests as
 * compact lists. No prose, nothing the Workspace already shows. The old
 * Alerts card is gone: the bell in the top row is the one place for them.
 */
const REQ_STATUS = {
  PENDING: ["progress", "Pending"],
  APPROVED: ["done", "Approved"],
  DENIED: ["broken", "Denied"],
};

function MiniCard({ icon, title, children }) {
  return (
    <section className="ok-dashcard">
      <header>
        <Icon name={icon} size={16} />
        {title}
      </header>
      {children}
    </section>
  );
}

export default function DashboardPane({
  size,
  onSize,
  onCollapse,
  active,
  loading,
  accounts,
  favorites,
  myRequests,
  accountsById,
  myActiveGrants,
  onSelect,
}) {
  const health = vaultHealth(accounts);
  const favoriteAccounts = accounts.filter((a) => favorites.includes(a.id)).sort((a, b) => a.name.localeCompare(b.name));
  const recent = myRequests.slice(0, 5);

  return (
    <Pane id="dash" icon="ui.dashboard" size={size} onSize={onSize} onCollapse={onCollapse} active={active}>
      {loading ? (
        <Skeleton kind="stat" n={3} />
      ) : (
        <>
          <div className="ok-hero">
            <Dial value={health} label="Vault health" size={132} />
            <div className="ok-stack ok-grow">
              <StatTile label="Entries" icon="ui.catalog" value={String(accounts.length)} />
            </div>
          </div>
          <StatTiles>
            <StatTile label="Weak passwords" icon="status.broken" value={String(weakCount(accounts))} />
            <StatTile label="Rotation due" icon="ui.sync" value={String(rotationDueCount(accounts))} />
            <StatTile label="My active grants" icon="ui.key" value={String(myActiveGrants)} />
          </StatTiles>

          <MiniCard icon="ui.heart" title="Favorites">
            {favoriteAccounts.length === 0 ? (
              <Empty icon="ui.heart" text="Tap a heart to keep an entry here." />
            ) : (
              favoriteAccounts.slice(0, 8).map((a) => (
                <button key={a.id} type="button" className="ok-mini ov-mini" onClick={() => onSelect(a.id)}>
                  <ChipIcon icon={entryIcon(a)} tone={entryTone(a)} />
                  <span className="ok-grow ok-ell">{a.name}</span>
                  <span className="end">{!isNote(a) && <Health value={a.healthScore} />}</span>
                </button>
              ))
            )}
          </MiniCard>

          <MiniCard icon="ui.history" title="My recent requests">
            {recent.length === 0 ? (
              <Empty icon="ui.inbox" text="No requests yet." />
            ) : (
              recent.map((r) => {
                const acct = r.account?.id ? accountsById[r.account.id] : null;
                const [kind, label] = REQ_STATUS[r.status] || ["todo", r.status];

                // grantExpiresAt is always populated once approved: a 24h
                // "must view by" deadline pre-reveal, then the real access
                // window post-reveal (services/accessRequests.ts +
                // routes/accounts.ts). Only ONGOING clears it, once revealed.
                let expiryText = null;
                if (r.status === "APPROVED") {
                  if (!acct?.hasGrant) {
                    expiryText = "expired, request again";
                  } else if (acct.grantExpiresAt) {
                    const info = getGrantExpirationInfo(acct.grantExpiresAt);
                    if (info) {
                      expiryText = info.expired ? "expired" : acct.grantFirstRevealedAt ? info.text : `view within ${info.text}`;
                    }
                  } else {
                    expiryText = "ongoing access";
                  }
                }

                return (
                  <button
                    key={r.id}
                    type="button"
                    className="ok-mini ov-mini"
                    disabled={!acct}
                    onClick={acct ? () => onSelect(acct.id) : undefined}
                  >
                    <Status kind={kind} label={label} iconOnly />
                    <span className="ok-grow ov-mini-txt">
                      <span className="ok-ell">{r.account?.name || "Deleted entry"}</span>
                      <span className="ov-sub ok-ell">
                        {formatRequestType(r.requestType)}
                        {expiryText && ` · ${expiryText}`}
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </MiniCard>
        </>
      )}
    </Pane>
  );
}
