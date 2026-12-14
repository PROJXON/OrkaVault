import React, { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/authContext";
import api from "../../lib/api";
import { NAV_BADGES_REFRESH_EVENT } from "../../lib/navBadges";
import { APP_NAME, versionPill } from "../../lib/appInfo";
import { AppMark, Icon, LoopSlot } from "../kit";
import { useLoop } from "../../lib/loop";
import LegalLinks from "../LegalLinks";
import IntegrationsFold from "./IntegrationsFold";
import AboutPanel from "./AboutPanel";
import { navFor, isWithin, groupHolds } from "./nav";

/*
 * The floating sidebar (DS SHELL §3 as refined by V2-BASELINE V1/V4/V5;
 * plan Phase 7 §2). Markup and class names are the DS's own (K.shell in
 * orka-v2.js), so orka-v2.css styles it; the few OrkaVault extras (nested
 * Policies, "Coming soon", legal links) are in styles/orkavault.css.
 *
 * The whole sidebar is the collapse control: a click on empty sidebar space
 * folds it to the 72 px rail, a click on the rail opens it. The chevron in
 * the brand row is the keyboard way to do the same.
 */

function readFlag(key) {
  try {
    const v = localStorage.getItem(key);
    return v === null ? null : v === "1";
  } catch {
    return null;
  }
}
function writeFlag(key, on) {
  try {
    localStorage.setItem(key, on ? "1" : "0");
  } catch {
    // storage blocked: the choice lasts for this page view
  }
}
const groupKey = (id) => `orka.nav.group.${id}`;
const POLICIES_OPEN_KEY = "orka.nav.docsPolicies"; // Phase 4d key, kept

export default function Sidebar({ collapsed, onToggleCollapse, onNavigate }) {
  const { user, orkaAuth } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { pathname } = location;
  const groups = navFor(user.role, orkaAuth);
  const [aboutOpen, setAboutOpen] = useState(false);
  // Weekly loop (Phase 9, MANAGER/ADMIN only, R7). Follows the previewed
  // role, so "View as User" hides it like the rest of the staff nav.
  const loop = useLoop(user.role === "MANAGER" || user.role === "ADMIN", pathname);

  // ---- folding groups: a folded group opens by itself when it holds the current page
  const [folded, setFolded] = useState(() =>
    Object.fromEntries(
      groups.map((g) => [g.id, (readFlag(groupKey(g.id)) ?? !!g.foldedByDefault) && !groupHolds(g, pathname)]),
    ),
  );
  const [policiesOpen, setPoliciesOpen] = useState(
    () => isWithin(pathname, "/docs/policies") || readFlag(POLICIES_OPEN_KEY) === true,
  );
  useEffect(() => {
    const holding = groups.filter((g) => groupHolds(g, pathname)).map((g) => g.id);
    if (holding.length) setFolded((f) => ({ ...f, ...Object.fromEntries(holding.map((id) => [id, false])) }));
    if (isWithin(pathname, "/docs/policies")) setPoliciesOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
  const toggleGroup = (g) =>
    setFolded((f) => {
      const next = !(f[g.id] ?? g.foldedByDefault);
      writeFlag(groupKey(g.id), next);
      return { ...f, [g.id]: next };
    });
  const togglePolicies = () =>
    setPoliciesOpen((o) => {
      writeFlag(POLICIES_OPEN_KEY, !o);
      return !o;
    });

  // ---- counts: pending approvals (MANAGER/ADMIN), pending registrations (ADMIN,
  // OrkaAuth off only: with it on, sign-ups are decided in OrkaAuth, Phase 11f).
  // Cheap count endpoints, polled each minute and refreshed at once on
  // NAV_BADGES_REFRESH_EVENT so actions elsewhere clear them quickly.
  const [counts, setCounts] = useState({ approvals: 0, users: 0 });
  useEffect(() => {
    const isStaff = user.role === "MANAGER" || user.role === "ADMIN";
    const isAdmin = user.role === "ADMIN" && !orkaAuth;
    if (!isStaff) {
      setCounts({ approvals: 0, users: 0 });
      return undefined;
    }
    let cancelled = false;
    const load = async () => {
      // Each count fails on its own; a transient failure keeps the last value.
      const [approvals, users] = await Promise.allSettled([
        api.get("/requests/pending-count"),
        isAdmin ? api.get("/users/pending-count") : Promise.resolve(null),
      ]);
      if (cancelled) return;
      setCounts((c) => ({
        approvals: approvals.status === "fulfilled" ? approvals.value.data.count : c.approvals,
        users: !isAdmin ? 0 : users.status === "fulfilled" ? users.value.data.count : c.users,
      }));
    };
    load();
    const id = setInterval(load, 60000);
    window.addEventListener(NAV_BADGES_REFRESH_EVENT, load);
    return () => {
      cancelled = true;
      clearInterval(id);
      window.removeEventListener(NAV_BADGES_REFRESH_EVENT, load);
    };
  }, [user.role, orkaAuth, pathname]);

  // ---- Add: creating entries is ADMIN-only (POST /api/accounts); everyone
  // else gets Request access, which starts from an entry in the Vault.
  const canCreate = user.role === "ADMIN";
  const addLabel = canCreate ? "Add entry" : "Request access";
  const onAdd = () => {
    if (canCreate) {
      navigate("/vault?add=1");
    } else {
      navigate("/vault");
      // Request access needs an entry: put the cursor in the search.
      setTimeout(() => document.getElementById("okSearch")?.focus(), 0);
    }
    onNavigate?.();
  };

  // A click on the sidebar that isn't on a control folds or opens it.
  const onShellClick = (e) => {
    // React events bubble out of portals (the About panel) too: only real
    // clicks on the sidebar's own DOM count.
    if (!e.currentTarget.contains(e.target)) return;
    if (e.target.closest("a,button,input,select,textarea,label,[aria-disabled],.sidenav-legal")) return;
    onToggleCollapse();
  };

  const renderItem = (it, child = false) => {
    const cls = `nav-item${child ? " ov-nav-child" : ""}`;
    if (it.disabled) {
      return (
        <div
          key={it.id}
          className={`${cls} ov-nav-disabled`}
          aria-disabled="true"
          data-tip-collapsed={it.comingSoon ? `${it.label} (coming soon)` : it.label}
        >
          {it.icon && <Icon name={it.icon} size={18} className="nav-ico" />}
          <span className="lbl">{it.label}</span>
          {it.comingSoon && <span className="ov-soon">Coming soon</span>}
        </div>
      );
    }
    // A parent is current on its own page, and on a child page while its
    // children aren't showing (folded, or the rail); otherwise the child is.
    const current = it.children
      ? pathname === it.href || (isWithin(pathname, it.href) && (!policiesOpen || collapsed))
      : isWithin(pathname, it.href);
    const n = it.count ? counts[it.count] : 0;
    const link = (
      <Link
        key={it.id}
        to={it.href}
        className={cls}
        aria-current={current ? "page" : undefined}
        data-tip-collapsed={it.label}
        onClick={onNavigate}
      >
        {it.icon && <Icon name={it.icon} size={18} className="nav-ico" />}
        <span className="lbl">{it.label}</span>
        {n > 0 && (
          <span className="count attention" data-tip={`${n} ${it.countTip}`}>
            {n > 99 ? "99+" : n}
          </span>
        )}
      </Link>
    );
    if (!it.children) return link;

    const childrenId = `nav-children-${it.id}`;
    return (
      <div key={it.id}>
        <div className="ov-nav-parent">
          {link}
          <button
            type="button"
            className="ov-nav-toggle"
            aria-expanded={policiesOpen}
            aria-controls={childrenId}
            aria-label={`${policiesOpen ? "Collapse" : "Expand"} ${it.label}`}
            onClick={togglePolicies}
          >
            <Icon name="ui.chev-right" size={14} />
          </button>
        </div>
        {policiesOpen && (
          <div id={childrenId} className="ov-nav-children">
            {it.children.map((c) => renderItem(c, true))}
          </div>
        )}
      </div>
    );
  };

  return (
    <nav className="sidenav" aria-label={APP_NAME} onClick={onShellClick}>
      <div className="brand-mark">
        <AppMark app="orca" size="brand" label="" />
        <span className="brand-name">
          <span className="lead">Orka</span>
          <span className="nm2">Vault</span>
        </span>
        <button
          type="button"
          className="rail-btn"
          onClick={onToggleCollapse}
          aria-label={`${collapsed ? "Expand" : "Collapse"} the sidebar`}
          aria-expanded={!collapsed}
          data-tip={collapsed ? "Expand" : "Collapse"}
        >
          <Icon name={collapsed ? "ui.rail-open" : "ui.rail-close"} size={16} />
        </button>
      </div>

      <div className="sidenav-top">
        <button type="button" className="ok-add" onClick={onAdd} aria-label={addLabel} data-tip-collapsed={addLabel}>
          <span className="plus">
            <Icon name="ui.add" size={18} />
          </span>
          <span className="lbl">{addLabel}</span>
        </button>
      </div>

      <div className="sidenav-scroll scroll-area">
        {groups.map((g) => {
          const shut = !!folded[g.id];
          return (
            <div key={g.id} className="nav-group" data-closed={shut ? "true" : undefined}>
              <button
                type="button"
                className="nav-kicker"
                aria-expanded={!shut}
                onClick={() => toggleGroup(g)}
              >
                <span>{g.kicker}</span>
                <Icon name="ui.down" size={12} />
              </button>
              <div className="nav-items">{g.items.map((it) => renderItem(it))}</div>
            </div>
          );
        })}
      </div>

      <div className="sidenav-foot">
        {/* Progress card (MANAGER/ADMIN, Phase 9): opens the loop card on Home. */}
        {loop && (
          <LoopSlot
            done={loop.done}
            total={loop.total}
            complete="Week complete"
            onClick={() => {
              navigate("/home#loop");
              onNavigate?.();
            }}
          />
        )}
        {user.role === "ADMIN" && <IntegrationsFold onNavigate={onNavigate} />}
        <LegalLinks className="sidenav-legal" onNavigate={onNavigate} />
        <div className="foot-last">
          <button
            type="button"
            className="about-bar"
            onClick={() => setAboutOpen(true)}
            aria-label={`About ${APP_NAME}, version ${versionPill()}`}
            data-tip-collapsed={`About ${APP_NAME}`}
          >
            <Icon name="ui.info" size={16} />
            <span className="lbl">About {APP_NAME}</span>
            <span className="ver">{versionPill()}</span>
          </button>
        </div>
      </div>
      <AboutPanel open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </nav>
  );
}
