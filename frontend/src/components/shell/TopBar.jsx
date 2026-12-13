import React, { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { UserRound, MonitorCog, Accessibility, LogOut } from "lucide-react";
import { useAuth } from "../../lib/authContext";
import { useTheme } from "../../lib/themeContext";
import { orkaAuthLinks } from "../../lib/orkaAuthLinks";
import { Avatar, Icon, Menu, usePop } from "../kit";
import NotificationBell from "../NotificationBell";
import { crumbsFor } from "./crumbs";

/*
 * The top row (DS SHELL §2 as refined by V2-BASELINE V2; plan Phase 7 §3).
 * Transparent bar; its children float: the path pill (left, hidden under
 * 1000 px), the search in the true center of the window, and one cluster on
 * the right: role segment · theme switch · bell · profile oval.
 *
 * The role segment is a frontend-only preview (authContext viewAsRole): nav
 * and route guards follow it, the API still enforces the real role.
 */
const ROLES = [
  { role: "USER", label: "User", icon: "ui.role-user" },
  { role: "MANAGER", label: "Manager", icon: "ui.owner" },
  { role: "ADMIN", label: "Admin", icon: "ui.admin" },
];
const RANK = { USER: 0, MANAGER: 1, ADMIN: 2 };

export default function TopBar({ crumbTail }) {
  const { user, realUser, logout, signedOutPath, realRole, viewAsRole, canPreview, setViewAsRole, orkaAuth, portalUrl } =
    useAuth();
  const links = orkaAuth ? orkaAuthLinks(portalUrl) : null;
  const { theme, themeSetting, setThemeSetting, toggleTheme, a11y, toggleA11y } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const pop = usePop();
  const [search, setSearch] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    setSearch(location.pathname === "/vault" ? params.get("q") || "" : "");
  }, [location.pathname, location.search]);

  const submitSearch = (e) => {
    e.preventDefault();
    navigate(search ? `/vault?q=${encodeURIComponent(search)}` : "/vault");
  };

  const handleLogout = async () => {
    try {
      await logout();
      navigate(signedOutPath);
    } catch (err) {
      if (err.response?.data?.code === "orkaauth_signout_incomplete") {
        pop(err.response.data.error, { kind: "failed" });
        navigate(signedOutPath);
        return;
      }
      pop("Couldn't sign you out. Check your connection and try again.", { kind: "failed" });
    }
  };

  const crumbs = crumbsFor(location.pathname, crumbTail);
  const inUse = viewAsRole || realRole;
  const segRoles = ROLES.filter((r) => RANK[r.role] <= RANK[realRole]);
  // The profile shows who is signed in, not the previewed role.
  const me = realUser || user;
  const firstName = String(me.name || me.email || "").split(" ")[0];
  const avatarSrc = me.avatarUrl
    ? me.avatarUrl.startsWith("http")
      ? me.avatarUrl
      : `${import.meta.env.VITE_API_URL?.replace(/\/api\/?$/, "") || ""}${me.avatarUrl}`
    : null;

  return (
    <header className="topnav">
      <div className="top-left">
        {crumbs.length > 0 && (
          <nav className="crumb-trail" aria-label="Location">
            {crumbs.map((c, i) => (
              <React.Fragment key={`${i}-${c.label}`}>
                {i > 0 && (
                  <span className="sep" aria-hidden="true">
                    <Icon name="ui.chev-right" size={12} />
                  </span>
                )}
                <span
                  className={`crumb${i === crumbs.length - 1 ? " cur" : ""}`}
                  aria-current={i === crumbs.length - 1 ? "page" : undefined}
                >
                  {c.icon && <Icon name={c.icon} size={14} />}
                  {c.label}
                </span>
              </React.Fragment>
            ))}
          </nav>
        )}
      </div>

      <div className="top-center">
        <form onSubmit={submitSearch} role="search" className="globalsearch">
          <Icon name="ui.search" />
          <label htmlFor="okSearch" className="ok-sr">
            Search the vault
          </label>
          <input
            id="okSearch"
            type="search"
            placeholder="Search the vault"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            autoComplete="off"
          />
        </form>
      </div>

      <div className="topnav-right">
        <div className="top-cluster">
          {canPreview && (
            <div className="role-seg" role="group" aria-label="View as">
              {segRoles.map((r) => (
                <button
                  key={r.role}
                  type="button"
                  aria-pressed={inUse === r.role}
                  onClick={() => setViewAsRole(r.role === realRole ? null : r.role)}
                  data-tip={
                    r.role === realRole ? `Your role: ${r.label}` : `Preview as ${r.label} (the server still uses your real role)`
                  }
                >
                  <Icon name={r.icon} size={14} />
                  <span className="lbl">{r.label}</span>
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            className="tswitch"
            role="switch"
            aria-checked={theme === "dark"}
            aria-label="Dark mode"
            data-tip={theme === "dark" ? "Light mode" : "Dark mode"}
            onClick={toggleTheme}
          >
            <span className="knob" />
            <Icon name="ui.moon" size={14} className="i-moon" />
            <Icon name="ui.sun" size={14} className="i-sun" />
          </button>

          <NotificationBell />

          <Menu
            label="Profile"
            header={
              <div className="ov-menu-who">
                <div className="nm">{me.name}</div>
                <div className="em">{me.email}</div>
              </div>
            }
            trigger={(p) => (
              <button type="button" className="profile-oval" aria-label={`Profile: ${me.name}`} {...p}>
                {avatarSrc ? (
                  <img src={avatarSrc} alt="" className="ok-mark" style={{ objectFit: "cover" }} />
                ) : (
                  <Avatar name={me.name || me.email} className="ov-oval-av" />
                )}
                <span className="nm">{firstName}</span>
                <Icon name="ui.down" size={14} />
              </button>
            )}
            items={[
              "-",
              { label: "Profile", icon: UserRound, onSelect: () => navigate("/profile") },
              // OrkaAuth (Phase 11d): sign-in settings live in the portal. Same-tab
              // links; hidden when the flag is off or the portal URL is missing.
              ...(links
                ? [
                    "-",
                    { heading: "OrkaAuth account" },
                    { label: "Back to OrkaAuth", icon: "ui.grid", href: links.home, external: true },
                    { label: "Change password", icon: "ui.key", href: links.password, external: true },
                    { label: "Two-factor authentication", icon: "progress.shield", href: links.mfa, external: true },
                    "-",
                  ]
                : []),
              {
                label: "Match system theme",
                icon: MonitorCog,
                checked: themeSetting === "system",
                onSelect: () => setThemeSetting(themeSetting === "system" ? theme : "system"),
              },
              { label: "Accessibility mode", icon: Accessibility, checked: !!a11y, onSelect: toggleA11y },
              "-",
              { label: "Sign out", icon: LogOut, onSelect: handleLogout },
            ]}
          />
        </div>
      </div>
    </header>
  );
}
