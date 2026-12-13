import React from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../lib/authContext";
import { orkaAuthLinks } from "../lib/orkaAuthLinks";
import AuthFrame from "../components/AuthFrame";
import { Icon, Loader } from "../components/kit";

// /no-access (Phase 11c, OrkaAuth on). The person signed in to OrkaAuth but
// holds no OrkaVault role: the backend's callback sends them here, and
// lib/api.js does on a 403 `orkaauth_no_access`. No sign-in button: trying
// again can't succeed until an admin grants a role (GUIDE §2, no retry).

export default function NoAccess() {
  const { loading, orkaAuth, portalUrl } = useAuth();
  const links = orkaAuthLinks(portalUrl);

  if (loading) {
    return (
      <AuthFrame title="No access">
        <Loader lg />
      </AuthFrame>
    );
  }
  if (!orkaAuth) return <Navigate to="/login" replace />;

  return (
    <AuthFrame title="You don't have access to OrkaVault">
      <div className="ov-form-stack">
        <p className="ov-auth-lead">
          <Icon name="ui.lock" size={18} />
          Ask OrkaVault's admin to grant you a role. Then open OrkaVault again.
        </p>
        {links && (
          <p className="ov-auth-switch">
            <a href={links.home}>Back to OrkaAuth</a>
          </p>
        )}
      </div>
    </AuthFrame>
  );
}
