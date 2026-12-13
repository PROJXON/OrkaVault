import React, { useEffect, useState } from "react";
import { useNavigate, useLocation, useSearchParams, Link } from "react-router-dom";
import { useAuth } from "../lib/authContext";
import { orkaAuthUrl } from "../lib/api";
import { GoogleLogin } from "@react-oauth/google";
import GoogleAuthGate from "../components/GoogleAuthGate";
import SystemUseBanner from "../components/SystemUseBanner";
import AuthFrame, { PasswordField } from "../components/AuthFrame";
import { Btn, Check, Field, Icon, Loader } from "../components/kit";
import { generateDeviceKey, signChallenge, savePrivateKey } from "../lib/webCryptoMfa";

// Sign in (V2 Phase 11): one raised card on the grid canvas (AuthFrame), one
// filled button. The sign-in, Google and MFA flows are unchanged (R14).
//
// Phase 11c: with OrkaAuth on (GET /api/auth/mode) the page is one button
// that hands over to the backend's OrkaAuth sign-in instead. Nothing starts
// until it's pressed.

export default function Login() {
  const { loading, orkaAuth, user } = useAuth();
  if (loading) {
    return (
      <AuthFrame title="Sign in to OrkaVault">
        <Loader lg label="Checking your session" />
      </AuthFrame>
    );
  }
  return orkaAuth ? <OrkaAuthSignIn signedIn={Boolean(user)} /> : <ClassicLogin />;
}

/** Only a same-site app path, else "/" (the backend checks it again). */
function safeNext(value) {
  return typeof value === "string" && /^\/(?![/\\])/.test(value) && !value.startsWith("/login") ? value : "/";
}

function OrkaAuthSignIn({ signedIn }) {
  const location = useLocation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNext(location.state?.from || params.get("next"));
  // The bundled desktop build (file://) can't receive the sign-in redirect.
  const fileBuild = window.location.protocol === "file:";
  const [starting, setStarting] = useState(false);

  // Sign-in starts only when the user presses the button (user decision,
  // 2026-12-08), never on page load.
  const start = () => {
    setStarting(true);
    window.location.assign(orkaAuthUrl("login", next));
  };

  // Already signed in (e.g. back on /login by hand): continue to the app.
  useEffect(() => {
    if (signedIn) navigate(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <AuthFrame title="Sign in to OrkaVault">
      <SystemUseBanner />
      {fileBuild ? (
        <div className="ov-mpage-error" role="alert">
          <span>This copy of the desktop app can't use the new sign-in. Open OrkaVault in your browser, or install the updated desktop app.</span>
        </div>
      ) : (
        <div className="ov-form-stack">
          <p className="ov-auth-lead">
            <Icon name="progress.shield" size={18} />
            You sign in to OrkaVault with your OrkaAuth account.
          </p>
          <Btn kind="filled" size="lg" icon="ui.login" className="ov-auth-main" loading={starting} onClick={start}>
            Sign in with OrkaAuth
          </Btn>
        </div>
      )}
    </AuthFrame>
  );
}

function ClassicLogin() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  
  // MFA States
  const [mfaRequired, setMfaRequired] = useState(false);
  const [tempToken, setTempToken] = useState("");
  const [challenge, setChallenge] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [rememberDevice, setRememberDevice] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  
  const { login, continueWithGoogle, mfaVerify } = useAuth();
  const navigate = useNavigate();

  // Attempt auto-signing if device is remembered
  const attemptDeviceSigning = async (challengeStr, token) => {
    const mfaDeviceId = localStorage.getItem("mfaDeviceId");
    if (!mfaDeviceId) return false;

    try {
      setIsLoading(true);
      const signature = await signChallenge(mfaDeviceId, challengeStr);
      await mfaVerify({
        tempToken: token,
        signature,
        mfaDeviceId,
      });
      navigate("/");
      return true;
    } catch (err) {
      console.warn("Could not sign challenge automatically. Falling back to TOTP.", err);
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    try {
      const res = await login(email, password);
      if (res?.mfaRequired) {
        setTempToken(res.tempToken);
        setChallenge(res.challenge);
        
        // Attempt automatic Web Crypto key signature bypass
        const signed = await attemptDeviceSigning(res.challenge, res.tempToken);
        if (!signed) {
          setMfaRequired(true);
        }
      } else {
        navigate("/");
      }
    } catch (err) {
      setError(err.response?.data?.error || "Login failed");
    }
  };

  const handleGoogleSuccess = async (credentialResponse) => {
    setError("");
    try {
      const res = await continueWithGoogle(credentialResponse.credential);
      if (res.action === "login") {
        if (res.mfaRequired) {
          setTempToken(res.tempToken);
          setChallenge(res.challenge);
          
          const signed = await attemptDeviceSigning(res.challenge, res.tempToken);
          if (!signed) {
            setMfaRequired(true);
          }
        } else {
          navigate("/");
        }
      } else if (res.action === "register") {
        navigate("/register", { state: { googleData: res.data } });
      }
    } catch (err) {
      setError(err.response?.data?.error || "Google login failed");
    }
  };

  const handleMfaSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (!totpCode) {
      setError("Please enter your MFA verification code.");
      return;
    }

    try {
      setIsLoading(true);
      let deviceKeyData = null;
      let deviceName = "";

      if (rememberDevice) {
        // Generate cryptographic key pair on the browser
        deviceKeyData = await generateDeviceKey();
        
        // Get simple device descriptive label
        const userAgent = navigator.userAgent;
        let os = "Linux";
        if (userAgent.includes("Windows")) os = "Windows";
        else if (userAgent.includes("Mac")) os = "macOS";
        
        let browser = "Browser";
        if (userAgent.includes("Chrome")) browser = "Chrome";
        else if (userAgent.includes("Firefox")) browser = "Firefox";
        else if (userAgent.includes("Safari") && !userAgent.includes("Chrome")) browser = "Safari";

        deviceName = `${browser} on ${os} (${new Date().toLocaleDateString()})`;
      }

      const res = await mfaVerify({
        tempToken,
        totpCode,
        ...(rememberDevice && deviceKeyData && {
          deviceName,
          publicKey: deviceKeyData.publicKey,
        }),
      });

      // If a device key registration succeeded, save private key to IndexedDB
      if (rememberDevice && res.mfaDeviceId && deviceKeyData) {
        await savePrivateKey(res.mfaDeviceId, deviceKeyData.privateKey);
      }

      navigate("/");
    } catch (err) {
      setError(err.response?.data?.error || "MFA verification failed");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthFrame title={mfaRequired ? "Verify it's you" : "Sign in to OrkaVault"}>
      <SystemUseBanner />
      {error && (
        <div className="ov-mpage-error" role="alert">
          <span>{error}</span>
        </div>
      )}

      {mfaRequired ? (
        <form className="ov-form-stack" onSubmit={handleMfaSubmit}>
          <p className="ov-auth-lead">
            <Icon name="progress.shield" size={18} />
            Enter the 6-digit code from your authenticator app.
          </p>
          <Field
            label="Verification code"
            required
            maxLength={6}
            pattern="[0-9]*"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            inputClassName="ov-otp-input ov-otp-wide"
            placeholder="123456"
            value={totpCode}
            onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ""))}
            disabled={isLoading}
          />
          <Check
            label="Remember this browser (keeps a key only on this device)"
            checked={rememberDevice}
            onChange={setRememberDevice}
            disabled={isLoading}
          />
          <Btn kind="filled" size="lg" type="submit" className="ov-auth-main" loading={isLoading}>
            Verify
          </Btn>
          <Btn
            kind="text"
            icon="ui.left"
            className="ov-auth-alt"
            disabled={isLoading}
            onClick={() => {
              setMfaRequired(false);
              setError("");
              setTotpCode("");
            }}
          >
            Back to sign in
          </Btn>
        </form>
      ) : (
        <form className="ov-form-stack" onSubmit={handleSubmit}>
          <Field
            label="Email"
            type="email"
            required
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <PasswordField
            label="Password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            shown={showPassword}
            onToggle={() => setShowPassword(!showPassword)}
          />
          <Btn kind="filled" size="lg" type="submit" className="ov-auth-main">
            Sign in
          </Btn>

          <p className="ov-auth-or">
            <span>or</span>
          </p>
          <div className="ov-auth-google">
            <GoogleAuthGate>
              <GoogleLogin
                onSuccess={handleGoogleSuccess}
                onError={() => setError("Google login failed")}
                useOneTap
                theme="outline"
                size="large"
                text="continue_with"
                shape="rectangular"
              />
            </GoogleAuthGate>
          </div>

          <p className="ov-auth-switch">
            No account yet? <Link to="/register">Register</Link>
          </p>
        </form>
      )}
    </AuthFrame>
  );
}
