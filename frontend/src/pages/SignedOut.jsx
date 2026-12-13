import React from "react";
import { useSearchParams, Navigate } from "react-router-dom";
import { useAuth } from "../lib/authContext";
import { orkaAuthUrl } from "../lib/api";
import AuthFrame from "../components/AuthFrame";
import { Btn, Icon, Loader } from "../components/kit";

// /signed-out (Phase 11c, OrkaAuth on). Where sign-out lands and where the
// backend sends a failed sign-in (?error=signin_failed). It never starts a
// sign-in by itself. Sign-out ends every OrkaAuth session (backend
// orkaAuthSignOut), so "Sign in again" asks for password and code.

export default function SignedOut() {
  const { loading, orkaAuth } = useAuth();
  const [params] = useSearchParams();
  const failed = params.get("error") === "signin_failed";

  if (loading) {
    return (
      <AuthFrame title="Signed out">
        <Loader lg />
      </AuthFrame>
    );
  }
  // Classic sign-in: this page has no role.
  if (!orkaAuth) return <Navigate to="/login" replace />;

  return (
    <AuthFrame title={failed ? "Sign-in didn't finish" : "You're signed out"}>
      <div className="ov-form-stack">
        {failed ? (
          <div className="ov-mpage-error" role="alert">
            <span>OrkaVault couldn't complete your sign-in. Try again. If it keeps failing, ask OrkaVault's admin.</span>
          </div>
        ) : (
          <p className="ov-auth-lead">
            <Icon name="ui.sign-out" size={18} />
            You're signed out of OrkaVault, OrkaAuth and your other apps. Signing in again asks for your password and code.
          </p>
        )}
        <Btn
          kind="filled"
          size="lg"
          icon="ui.login"
          className="ov-auth-main"
          onClick={() => window.location.assign(orkaAuthUrl("login"))}
        >
          Sign in again
        </Btn>
      </div>
    </AuthFrame>
  );
}
