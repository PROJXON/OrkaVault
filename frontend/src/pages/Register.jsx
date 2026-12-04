import React, { useState, useEffect } from "react";
import api from "../lib/api";
import { useNavigate, Link, useLocation } from "react-router-dom";
import { useAuth } from "../lib/authContext";
import { GoogleLogin } from "@react-oauth/google";
import GoogleAuthGate from "../components/GoogleAuthGate";
import SystemUseBanner from "../components/SystemUseBanner";
import ContentMarkdown from "../components/ContentMarkdown";
import AuthFrame, { PasswordField } from "../components/AuthFrame";
import { Btn, Check, Field } from "../components/kit";
import { useContent, useContentState } from "../lib/content";

// Register (V2 Phase 11): AuthFrame card, one filled button. The terms box
// label is the REGISTER_TERMS_LABEL content item (4b: legal text is never
// hardcoded); the submit and the Google button stay gated on it (R14).

export default function Register() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [department, setDepartment] = useState("");
  const [departments, setDepartments] = useState([]);
  const [startDate, setStartDate] = useState(
    new Date().toISOString().split("T")[0],
  );
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const { register, continueWithGoogle } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [googleId, setGoogleId] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [isFirstUser, setIsFirstUser] = useState(false);
  const [setupToken, setSetupToken] = useState("");
  // NEW-FEAT §4.3: required, unchecked by default. Gates both the form
  // submit and the Google button; the backend rejects a missing version too.
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  // The checkbox accepts the current TERMS and PRIVACY versions; the backend
  // rejects anything else (Phase 4b).
  const termsLabel = useContent("REGISTER_TERMS_LABEL");
  const terms = useContent("TERMS");
  const privacy = useContent("PRIVACY");
  const { refreshContent } = useContentState();

  useEffect(() => {
    api.get("/auth/setup-status").then((res) => {
      setIsFirstUser(res.data.isFirstUser);
    }).catch(() => {});
    api.get("/departments").then((res) => {
      setDepartments(res.data);
      if (res.data.length > 0) setDepartment((d) => d || res.data[0].name);
    }).catch(() => {});
  }, []);

  const generateSecurePassword = () => {
    const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*()_+";
    let pwd = "";
    for (let i = 0; i < 16; i++) {
      pwd += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return pwd;
  };

  useEffect(() => {
    if (location.state?.googleData) {
      const { name, email, avatarUrl, googleId } = location.state.googleData;
      setName(name || "");
      setEmail(email || "");
      setAvatarUrl(avatarUrl || "");
      setGoogleId(googleId || "");
      setPassword(generateSecurePassword());
      setSuccess("Google details loaded. A secure random password has been generated for you. You can change it now or keep it.");
      setShowPassword(true); // Show the generated password
      // remove state to avoid re-triggering
      window.history.replaceState({}, document.title);
    }
  }, [location.state]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    if (!acceptedTerms) {
      setError("You must accept the Terms of Use and Privacy notice to register.");
      return;
    }
    try {
      const res = await api.post("/auth/register", {
        name,
        email,
        password,
        department,
        startDate,
        googleId,
        avatarUrl,
        setupToken: isFirstUser ? setupToken : undefined,
        acceptedVersions: { TERMS: terms?.version, PRIVACY: privacy?.version },
      });
      if (res.data.active) {
        setSuccess(
          "Admin account created successfully. Redirecting to login...",
        );
      } else {
        setSuccess(
          "Registration successful. Your account is pending admin approval. Redirecting to login...",
        );
      }
      setTimeout(() => navigate("/login"), 3000);
    } catch (err) {
      // The Terms or Privacy notice was re-published while this page was
      // open: load the new versions and ask the user to re-confirm.
      if (err.response?.data?.currentVersions) {
        await refreshContent();
        setAcceptedTerms(false);
        setError("The Terms of Use or Privacy notice was just updated. Review it, tick the box again and register.");
        return;
      }
      setError(err.response?.data?.error || "Registration failed");
    }
  };

  const handleGoogleSuccess = async (credentialResponse) => {
    setError("");
    try {
      const res = await continueWithGoogle(credentialResponse.credential);
      if (res.action === "login") {
        navigate("/"); // Already registered, logged them in
      } else if (res.action === "register") {
        const { name, email, avatarUrl, googleId } = res.data;
        setName(name || "");
        setEmail(email || "");
        setAvatarUrl(avatarUrl || "");
        setGoogleId(googleId || "");
        setPassword(generateSecurePassword());
        setSuccess("Google details loaded. A secure random password has been generated for you. You can change it now or keep it.");
        setShowPassword(true);
      }
    } catch (err) {
      setError(err.response?.data?.error || "Google auth failed");
    }
  };

  return (
    <AuthFrame title="Create your account">
      <SystemUseBanner />
      <form className="ov-form-stack" onSubmit={handleSubmit}>
        {error && (
          <div className="ov-mpage-error" role="alert">
            <span>{error}</span>
          </div>
        )}
        {success && (
          <div className="ov-note tone-success" role="status">
            <span>{success}</span>
          </div>
        )}
        <Field label="Full name" required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        <Field
          label="Email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <PasswordField
          label="Password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          shown={showPassword}
          onToggle={() => setShowPassword(!showPassword)}
        />
        <Field
          label="Department"
          type="select"
          required
          value={department}
          options={departments.map((d) => d.name)}
          onChange={(e) => setDepartment(e.target.value)}
        />

        {isFirstUser && (
          <Field
            label="Admin setup token"
            type="password"
            required
            autoComplete="off"
            hint="The one-time token from the server."
            value={setupToken}
            onChange={(e) => setSetupToken(e.target.value)}
          />
        )}

        {!isFirstUser && (
          <Field label="Start date" type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        )}

        <Check
          id="accept-terms"
          required
          className="ov-terms-check"
          checked={acceptedTerms}
          onChange={setAcceptedTerms}
          label={termsLabel ? <ContentMarkdown variant="inline">{termsLabel.body}</ContentMarkdown> : null}
        />

        <Btn kind="filled" size="lg" type="submit" className="ov-auth-main" disabled={!acceptedTerms}>
          Register
        </Btn>

        <p className="ov-auth-or">
          <span>or</span>
        </p>
        <div className="ov-auth-google">
          {/* GoogleLogin has no disabled prop, so it isn't mounted
              (no button, no One Tap) until the Terms box is checked. */}
          {acceptedTerms ? (
            <GoogleAuthGate>
              <GoogleLogin
                onSuccess={handleGoogleSuccess}
                onError={() => setError("Google authentication failed")}
                useOneTap
                theme="outline"
                size="large"
                text="continue_with"
                shape="rectangular"
              />
            </GoogleAuthGate>
          ) : (
            <p className="ov-muted-note">Accept the Terms of Use above to continue with Google.</p>
          )}
        </div>

        <p className="ov-auth-switch">
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </form>
    </AuthFrame>
  );
}
