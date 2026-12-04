import React, { useState, useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import Sidebar from "./shell/Sidebar";
import TopBar from "./shell/TopBar";
import { CrumbTailProvider } from "./shell/crumbs";
import { useAuth } from "../lib/authContext";
import { AppMark, Btn } from "./kit";

/*
 * The V2 floating shell (plan Phase 7; DS SHELL + V2-BASELINE V1–V5). The
 * markup is the DS's K.shell(): .app > header.topnav + .appbody >
 * nav.sidenav + main.workarea, so orka-v2.css lays it out: a tinted canvas
 * with the fading grid, every surface a raised card, 12 px gaps.
 *
 * Collapse: on desktop the rail is a per-device preference
 * (orka.nav.collapsed). At 700 px and under (the DS's phone breakpoint) the
 * sidebar is always the rail and opens over the page until you navigate.
 */
const COLLAPSE_KEY = "orka.nav.collapsed";
const PHONE_QUERY = "(max-width: 700px)";

function usePhone() {
  const [phone, setPhone] = useState(() => !!window.matchMedia?.(PHONE_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(PHONE_QUERY);
    if (!mq) return undefined;
    const onChange = () => setPhone(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return phone;
}

export default function DashboardLayout() {
  const location = useLocation();
  const { user, logout, realRole, viewAsRole, setViewAsRole } = useAuth();
  const titleCase = (r) => r.charAt(0) + r.slice(1).toLowerCase();
  const phone = usePhone();
  const [railPref, setRailPref] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [crumbTail, setCrumbTail] = useState(null);
  const collapsed = phone ? !phoneOpen : railPref;

  const toggleCollapse = () => {
    if (phone) {
      setPhoneOpen((o) => !o);
      return;
    }
    setRailPref((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      } catch {
        // storage blocked: the choice lasts for this page view
      }
      return !c;
    });
  };

  useEffect(() => {
    setPhoneOpen(false);
  }, [location.pathname, phone]);

  // If MFA is not enabled (or an admin required a new enrollment), hide the
  // sidebar/topbar and show a simplified configuration layout
  if (user && (!user.mfaEnabled || user.mfaResetRequired)) {
    return (
      <div className="ov-canvas ov-mfa-shell">
        <header className="ov-legal-top">
          <span className="ov-legal-brand">
            <AppMark size="md" label="" />
            OrkaVault
          </span>
          <span className="ov-legal-tools">
            <Btn kind="text" size="sm" icon="ui.sign-out" onClick={logout}>
              Sign out
            </Btn>
          </span>
        </header>
        <main className="ov-mfa-main">
          <Outlet />
        </main>
      </div>
    );
  }

  return (
    <CrumbTailProvider setTail={setCrumbTail}>
      <div className={`app${collapsed ? " nav-collapsed" : ""}`}>
        <TopBar crumbTail={crumbTail} />
        <div className="appbody">
          <Sidebar
            collapsed={collapsed}
            onToggleCollapse={toggleCollapse}
            onNavigate={phone ? () => setPhoneOpen(false) : undefined}
          />
          <main className="workarea" id="okWork">
            {viewAsRole && (
              <div className="preview-banner" role="status">
                <span>
                  Previewing OrkaVault as <strong>{titleCase(viewAsRole)}</strong>
                  {realRole && <>. Your account is still {titleCase(realRole)}.</>}
                </span>
                <button type="button" onClick={() => setViewAsRole(null)}>
                  Exit preview
                </button>
              </div>
            )}
            <div className="ov-work-scroll scroll-area">
              <Outlet />
            </div>
          </main>
        </div>
        {phone && phoneOpen && <div className="ov-phone-scrim" onClick={() => setPhoneOpen(false)} aria-hidden="true" />}
      </div>
    </CrumbTailProvider>
  );
}
