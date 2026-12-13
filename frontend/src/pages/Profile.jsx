import React, { useState, useEffect, useRef } from "react";
import api from "../lib/api";
import { useAuth } from "../lib/authContext";
import { format } from "date-fns";
import { deletePrivateKey } from "../lib/webCryptoMfa";
import { qrSvgDataUrl } from "../lib/qr";
import { orkaAuthLinks } from "../lib/orkaAuthLinks";
import MyAgreements from "../components/MyAgreements";
import {
  Avatar,
  Btn,
  Confirm,
  Empty,
  ErrorState,
  Facts,
  Field,
  Head,
  Icon,
  IconBtn,
  Skeleton,
  Table,
  TabPanel,
  Tabs,
  Tag,
  usePop,
} from "../components/kit";

/*
 * Profile (Phase 11). Page app, no page header: kit Tabs with icons.
 * Profile · Security (password + MFA + remembered devices) · Discord
 * (Manager/Admin) · My agreements. With OrkaAuth on (Phase 11d) there is no
 * Security tab: the Profile tab's "Sign-in and security" card links to the
 * portal instead. Until MFA is set up the page is only the
 * MFA card (the server's MFA allowlist blocks the rest anyway).
 * R14: the MFA setup / enable / disable / device-revoke calls and their
 * local key cleanup are unchanged; only the markup moved to the kit.
 */

const TAB_BASE = "profile-tabs";

function Note({ tone = "brand", icon, title, children }) {
  return (
    <div className={`ov-note tone-${tone}`}>
      {title && (
        <p className="ov-note-h">
          {icon && <Icon name={icon} size={16} />}
          {title}
        </p>
      )}
      {children}
    </div>
  );
}

function InlineError({ text, onDismiss }) {
  if (!text) return null;
  return (
    <div className="ov-mpage-error" role="alert">
      <span>{text}</span>
      {onDismiss && <IconBtn icon="ui.close" size="sm" label="Dismiss" onClick={onDismiss} />}
    </div>
  );
}

export default function Profile() {
  const pop = usePop();
  // orkaAuth (Phase 11c/11d): password and MFA live in OrkaAuth; their routes
  // are gone here, so the Profile tab links to the portal instead.
  const { user: authUser, fetchUser, orkaAuth, portalUrl } = useAuth();
  const orkaLinks = orkaAuthLinks(portalUrl);
  const [tab, setTab] = useState("profile");
  const [profile, setProfile] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: "", department: "", startDate: "" });
  const [error, setError] = useState("");
  const [passwordForm, setPasswordForm] = useState({ current: "", new: "", confirm: "" });
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [avatarUploading, setAvatarUploading] = useState(false);
  const fileInputRef = useRef(null);
  const [discordCode, setDiscordCode] = useState(null);
  const [discordCodeLoading, setDiscordCodeLoading] = useState(false);
  const [discordError, setDiscordError] = useState("");

  // MFA
  const [mfaDevices, setMfaDevices] = useState([]);
  const [mfaSetupData, setMfaSetupData] = useState(null);
  const [totpCode, setTotpCode] = useState("");
  const [mfaStep, setMfaStep] = useState("idle"); // idle, setup, disable_confirm
  const [mfaError, setMfaError] = useState("");
  const [mfaLoading, setMfaLoading] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState(null); // device row
  const [revoking, setRevoking] = useState(false);

  const fetchMfaDevices = async () => {
    try {
      const { data } = await api.get("/auth/mfa/devices");
      setMfaDevices(data);
    } catch (e) {
      console.error("Failed to load MFA devices", e);
    }
  };

  const handleMfaSetup = async () => {
    setMfaLoading(true);
    setMfaError("");
    try {
      const { data } = await api.post("/auth/mfa/setup");
      setMfaSetupData(data);
      setMfaStep("setup");
    } catch (e) {
      setMfaError("Failed to initiate MFA setup.");
    } finally {
      setMfaLoading(false);
    }
  };

  const handleMfaEnable = async (e) => {
    e.preventDefault();
    setMfaLoading(true);
    setMfaError("");
    try {
      await api.post("/auth/mfa/enable", { code: totpCode });
      pop(profile?.mfaResetRequired ? "New authenticator set up" : "MFA enabled");
      // A forced reset removed every remembered device on the server; drop
      // this browser's now-orphaned device key too.
      const staleDeviceId = profile?.mfaResetRequired && localStorage.getItem("mfaDeviceId");
      if (staleDeviceId) {
        localStorage.removeItem("mfaDeviceId");
        deletePrivateKey(staleDeviceId).catch(() => {});
      }
      setTotpCode("");
      setMfaStep("idle");
      setMfaSetupData(null);
      await fetchProfile();
      await fetchUser();
    } catch (e) {
      setMfaError(e.response?.data?.error || "Failed to enable MFA.");
    } finally {
      setMfaLoading(false);
    }
  };

  const handleMfaDisable = async (e) => {
    e.preventDefault();
    setMfaLoading(true);
    setMfaError("");
    try {
      await api.post("/auth/mfa/disable", { code: totpCode });
      pop("MFA disabled");
      setTotpCode("");
      setMfaStep("idle");

      const mfaDeviceId = localStorage.getItem("mfaDeviceId");
      if (mfaDeviceId) {
        localStorage.removeItem("mfaDeviceId");
        try {
          await deletePrivateKey(mfaDeviceId);
        } catch (dbErr) {
          console.warn("Could not delete private key from IndexedDB", dbErr);
        }
      }

      await fetchProfile();
      await fetchUser();
    } catch (e) {
      setMfaError(e.response?.data?.error || "Failed to disable MFA.");
    } finally {
      setMfaLoading(false);
    }
  };

  const askRevokeDevice = (dev) => {
    if (mfaDevices.length <= 1) {
      setMfaError("You need to set up a new MFA device before deleting the last one left.");
      return;
    }
    setRevokeTarget(dev);
  };

  const handleRevokeDevice = async () => {
    const deviceId = revokeTarget.id;
    setRevoking(true);
    try {
      await api.delete(`/auth/mfa/devices/${deviceId}`);
      pop("Device revoked");

      const currentDeviceId = localStorage.getItem("mfaDeviceId");
      if (currentDeviceId === deviceId) {
        localStorage.removeItem("mfaDeviceId");
        try {
          await deletePrivateKey(deviceId);
        } catch (dbErr) {
          console.warn("Could not delete private key from IndexedDB", dbErr);
        }
      }

      setRevokeTarget(null);
      fetchMfaDevices();
    } catch (e) {
      setRevokeTarget(null);
      setMfaError("Failed to revoke device.");
      pop("Couldn't revoke the device", { kind: "failed" });
    } finally {
      setRevoking(false);
    }
  };

  const formFromProfile = (data) => ({
    name: data?.name || "",
    department: data?.department || "",
    startDate: data?.startDate ? new Date(data.startDate).toISOString().split("T")[0] : "",
  });

  const fetchProfile = async () => {
    setLoadError(false);
    try {
      const { data } = await api.get("/profile/me");
      setProfile(data);
      setForm(formFromProfile(data));
    } catch (e) {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProfile();
    api
      .get("/departments")
      .then(({ data }) => setDepartments(data))
      .catch(() => {});
  }, []);

  // MFA counts as on only when no admin-forced re-enrollment is pending
  // (the server holds the user at setup until then).
  const mfaOn = !!profile?.mfaEnabled && !profile?.mfaResetRequired;

  useEffect(() => {
    if (mfaOn && !orkaAuth) {
      fetchMfaDevices();
    }
  }, [mfaOn, orkaAuth]);

  const handleSave = async (e) => {
    e?.preventDefault?.();
    setSaving(true);
    setError("");
    try {
      await api.patch("/profile/me", form);
      await fetchProfile();
      await fetchUser(); // refresh auth context so the top bar name updates
      setEditing(false);
      pop("Profile saved");
    } catch (e) {
      setError(e.response?.data?.error || "Failed to save profile.");
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarUploading(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("avatar", file);
      const { data } = await api.post("/profile/me/avatar", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setProfile((prev) => ({ ...prev, avatarUrl: data.avatarUrl }));
      await fetchUser();
      pop("Photo updated");
    } catch (e) {
      setError("Failed to upload photo. Max size is 5MB.");
    } finally {
      setAvatarUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handlePasswordSave = async (e) => {
    e.preventDefault();
    setPasswordError("");
    if (passwordForm.new !== passwordForm.confirm) {
      setPasswordError("New passwords do not match.");
      return;
    }
    if (passwordForm.new.length < 8) {
      setPasswordError("New password must be at least 8 characters long.");
      return;
    }

    setPasswordSaving(true);
    try {
      const { data } = await api.patch("/profile/password", {
        currentPassword: passwordForm.current,
        newPassword: passwordForm.new,
      });
      pop(data?.message || "Password updated");
      setPasswordForm({ current: "", new: "", confirm: "" });
    } catch (e) {
      setPasswordError(e.response?.data?.error || "Failed to update password.");
    } finally {
      setPasswordSaving(false);
    }
  };

  const handleGenerateDiscordCode = async () => {
    setDiscordCodeLoading(true);
    setDiscordError("");
    try {
      const { data } = await api.post("/integrations/discord/link-code");
      setDiscordCode(data.code);
    } catch (e) {
      setDiscordError("Failed to generate a Discord link code.");
    } finally {
      setDiscordCodeLoading(false);
    }
  };

  const apiBaseUrl = api.defaults.baseURL || "";
  const serverOrigin = apiBaseUrl.replace(/\/api\/?$/, "");
  const avatarSrc = profile?.avatarUrl
    ? profile.avatarUrl.startsWith("http")
      ? profile.avatarUrl
      : `${serverOrigin}${profile.avatarUrl}`
    : null;

  if (loading) {
    return (
      <div className="page ov-mpage">
        <div className="page-inner">
          <section className="ok-card">
            <Skeleton kind="row" n={4} />
          </section>
        </div>
      </div>
    );
  }
  if (loadError) {
    return (
      <div className="page ov-mpage">
        <div className="page-inner">
          <ErrorState text="Couldn't load your profile." onRetry={fetchProfile} />
        </div>
      </div>
    );
  }

  const mfaMissing = !mfaOn;
  const mfaReset = !!profile.mfaResetRequired;
  const isApprover = authUser?.role === "MANAGER" || authUser?.role === "ADMIN";
  const currentDeviceId = localStorage.getItem("mfaDeviceId");
  const digits = (v) => v.replace(/\D/g, "");

  /* ---------------- MFA card (also the whole page before setup) ---------------- */
  const mfaCard = (
    <section className="ok-card">
      <Head
        icon="progress.shield"
        tone={mfaOn ? "success" : "brand"}
        title="Two-factor authentication"
        tools={
          mfaOn ? (
            <Tag icon="status.done" tone="success">On</Tag>
          ) : (
            <Tag tone="warning">{mfaReset ? "Renewal required" : "Off"}</Tag>
          )
        }
      />
      <div className="ov-form-stack">
        <InlineError text={mfaError} onDismiss={() => setMfaError("")} />

        {mfaOn ? (
          <>
            <p className="ov-muted-note">
              Your account is protected with an authenticator app (Google Authenticator, Authy, etc.).
            </p>

            {mfaStep === "disable_confirm" ? (
              <form onSubmit={handleMfaDisable} className="ov-form-stack">
                <Note tone="warning" icon="status.attention" title="Disable two-factor authentication">
                  <span>This lowers your account security. Enter the current code from your authenticator app to confirm.</span>
                </Note>
                <Field
                  label="6-digit code"
                  required
                  maxLength={6}
                  pattern="[0-9]*"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  inputClassName="ov-otp-input"
                  value={totpCode}
                  onChange={(e) => setTotpCode(digits(e.target.value))}
                  disabled={mfaLoading}
                />
                <div className="ov-row-actions ov-start">
                  <Btn kind="danger" type="submit" icon="ui.unlock" loading={mfaLoading}>
                    Disable MFA
                  </Btn>
                  <Btn
                    kind="text"
                    disabled={mfaLoading}
                    onClick={() => {
                      setMfaStep("idle");
                      setTotpCode("");
                      setMfaError("");
                    }}
                  >
                    Cancel
                  </Btn>
                </div>
              </form>
            ) : (
              <div>
                <Btn kind="outlined" icon="ui.unlock" className="ov-danger-text" onClick={() => setMfaStep("disable_confirm")}>
                  Disable MFA
                </Btn>
              </div>
            )}

            <div className="ov-subsec">
              <Head icon="ui.phone-screen" title="Remembered devices" />
              <p className="ov-muted-note">
                These browsers skip the MFA prompt using a key stored only in that browser.
              </p>
              <Table
                caption="Remembered devices"
                cols={[
                  {
                    key: "name",
                    label: "Device / browser",
                    render: (d) => (
                      <span className="ov-cell-main">
                        {d.name} {currentDeviceId === d.id && <Tag tone="brand">This browser</Tag>}
                      </span>
                    ),
                  },
                  {
                    key: "createdAt",
                    label: "Registered",
                    sortValue: (d) => new Date(d.createdAt).getTime(),
                    render: (d) => format(new Date(d.createdAt), "MMM d, yyyy"),
                  },
                  {
                    key: "lastUsedAt",
                    label: "Last used",
                    sortValue: (d) => new Date(d.lastUsedAt).getTime(),
                    render: (d) => format(new Date(d.lastUsedAt), "MMM d, HH:mm"),
                  },
                  {
                    key: "actions",
                    label: <span className="ok-sr">Actions</span>,
                    sortable: false,
                    num: true,
                    render: (d) => (
                      <IconBtn icon="ui.trash" size="sm" label={`Revoke ${d.name}`} tip="Revoke" onClick={() => askRevokeDevice(d)} />
                    ),
                  },
                ]}
                rows={mfaDevices}
                empty={<Empty icon="ui.phone-screen" text="No remembered devices." />}
              />
            </div>
          </>
        ) : mfaStep === "setup" && mfaSetupData ? (
          <form onSubmit={handleMfaEnable} className="ov-form-stack">
            <div className="ov-mfa-setup">
              <div className="ov-mfa-qr">
                <img
                  src={qrSvgDataUrl(mfaSetupData.otpauth)}
                  alt="MFA QR code"
                  className="ov-qr-img"
                />
              </div>
              <div className="ov-form-stack">
                <p className="ok-kicker">1 · Scan the QR code</p>
                <p className="ov-muted-note">
                  Open your authenticator app (Google Authenticator, Authy, Microsoft Authenticator) and scan the code.
                </p>
                <p className="ok-kicker">Or enter the key manually</p>
                <code className="ov-mfa-secret">{mfaSetupData.secret}</code>
              </div>
            </div>
            <div className="ov-subsec ov-form-stack">
              <p className="ok-kicker">2 · Verify to enable</p>
              <Field
                label="6-digit code"
                required
                maxLength={6}
                pattern="[0-9]*"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
                inputClassName="ov-otp-input"
                value={totpCode}
                onChange={(e) => setTotpCode(digits(e.target.value))}
                disabled={mfaLoading}
              />
              <div className="ov-row-actions ov-start">
                <Btn kind="filled" type="submit" icon="status.check" loading={mfaLoading}>
                  Verify &amp; enable
                </Btn>
                <Btn
                  kind="text"
                  disabled={mfaLoading}
                  onClick={() => {
                    setMfaStep("idle");
                    setTotpCode("");
                    setMfaSetupData(null);
                    setMfaError("");
                  }}
                >
                  Cancel
                </Btn>
              </div>
            </div>
          </form>
        ) : (
          <>
            <p className="ov-muted-note">
              {mfaReset
                ? "Your current authenticator code stops working once the new one is set up."
                : "Besides your password you'll be asked for a rotating 6-digit code from an authenticator app."}
            </p>
            <div>
              <Btn kind="filled" icon="ui.lock" loading={mfaLoading} onClick={handleMfaSetup}>
                {mfaReset ? "Set up new authenticator" : "Set up MFA"}
              </Btn>
            </div>
          </>
        )}
      </div>
    </section>
  );

  if (mfaMissing) {
    return (
      <div className="page ov-mpage">
        <div className="page-inner ov-narrow">
          {mfaReset ? (
            <Note tone="warning" icon="status.attention" title="Set up a new authenticator to continue">
              <span>
                An administrator requires everyone to renew their two-factor authentication. In your authenticator
                app, delete the old OrkaVault entry, then scan the new QR code and enter the code it shows.
                Remembered devices were signed out, so you'll be asked for a code at your next sign-in.
              </span>
            </Note>
          ) : (
            <Note tone="warning" icon="status.attention" title="Set up two-factor authentication to continue">
              <span>
                Every OrkaVault account needs an authenticator app. Scan the QR code and enter the code it shows.
              </span>
            </Note>
          )}
          {mfaCard}
        </div>
      </div>
    );
  }

  const tabs = [
    { value: "profile", label: "Profile", icon: "ui.profile" },
    // OrkaAuth: password and MFA moved to the Profile tab's "Sign-in and
    // security" card, so the Security tab would be empty.
    ...(orkaAuth ? [] : [{ value: "security", label: "Security", icon: "ui.lock" }]),
    ...(isApprover ? [{ value: "discord", label: "Discord", icon: "object.connector" }] : []),
    { value: "agreements", label: "My agreements", icon: "object.policy" },
  ];

  return (
    <div className="page ov-mpage">
      <div className="page-inner ov-narrow">
        <Tabs items={tabs} value={tab} onChange={setTab} idBase={TAB_BASE} label="Profile sections" />

        {tab === "profile" && (
          <TabPanel idBase={TAB_BASE} value="profile" className="ov-form-stack ov-tabpanel">
            <InlineError text={error} onDismiss={() => setError("")} />

            <section className="ok-card">
              <div className="ov-me">
                <div className="ov-me-photo">
                  {avatarSrc ? (
                    <img src={avatarSrc} alt="" className="ov-me-img" />
                  ) : (
                    <Avatar name={profile.name || profile.email} size="xl" />
                  )}
                  <IconBtn
                    icon="ui.screenshot"
                    size="sm"
                    label="Upload photo"
                    className="ov-me-cam"
                    disabled={avatarUploading}
                    onClick={() => fileInputRef.current?.click()}
                  />
                  <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={handleAvatarChange} />
                </div>
                <div className="ov-me-txt">
                  <h2 className="ok-h2">{profile.name}</h2>
                  <span className="ov-sub">{profile.email}</span>
                  <span className="ov-tags">
                    <Tag icon={profile.role === "ADMIN" ? "ui.admin" : profile.role === "MANAGER" ? "ui.owner" : "ui.role-user"}>
                      {profile.role?.charAt(0) + profile.role?.slice(1).toLowerCase()}
                    </Tag>
                    {avatarUploading && <Tag tone="brand">Uploading…</Tag>}
                  </span>
                </div>
              </div>
            </section>

            <section className="ok-card">
              <Head
                icon="object.id-card"
                title="Personal information"
                tools={
                  !editing && (
                    <Btn kind="outlined" size="sm" icon="ui.edit" onClick={() => setEditing(true)}>
                      Edit
                    </Btn>
                  )
                }
              />
              {editing ? (
                <form onSubmit={handleSave}>
                  <div className="ov-form-grid">
                    <Field
                      className="ov-span2"
                      label="Full name"
                      required
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                    />
                    {/* OrkaAuth: department comes from OrkaHR (the server ignores it). */}
                    {!orkaAuth && (
                      <Field
                        label="Department"
                        type="select"
                        value={form.department}
                        placeholder={form.department ? undefined : "Select…"}
                        options={departments.map((d) => d.name)}
                        onChange={(e) => setForm({ ...form, department: e.target.value })}
                      />
                    )}
                    <Field
                      label="Start date"
                      type="date"
                      value={form.startDate}
                      onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                    />
                  </div>
                  <div className="ov-form-actions">
                    <Btn
                      kind="text"
                      disabled={saving}
                      onClick={() => {
                        setEditing(false);
                        setError("");
                        setForm(formFromProfile(profile));
                      }}
                    >
                      Cancel
                    </Btn>
                    <Btn kind="filled" type="submit" icon="ui.save" loading={saving}>
                      Save
                    </Btn>
                  </div>
                </form>
              ) : (
                <Facts
                  rows={[
                    { icon: "ui.profile", label: "Full name", value: profile.name },
                    {
                      icon: "ui.mail",
                      label: "Email",
                      value: (
                        <span data-tip="Email can't be changed here. Ask an admin.">{profile.email}</span>
                      ),
                    },
                    { icon: "object.team", label: "Department", value: profile.department || "Not set" },
                    {
                      icon: "ui.calendar",
                      label: "Start date",
                      value: profile.startDate ? format(new Date(profile.startDate), "MMM d, yyyy") : "Not set",
                    },
                    {
                      icon: "ui.admin",
                      label: "Role",
                      value: <span data-tip="Assigned by an admin">{profile.role?.charAt(0) + profile.role?.slice(1).toLowerCase()}</span>,
                    },
                    ...(profile.clearanceLevel
                      ? [{ icon: "ui.lock", label: "Clearance", value: profile.clearanceLevel }]
                      : []),
                  ]}
                />
              )}
            </section>

            {orkaAuth && (
              <section className="ok-card">
                <Head icon="progress.shield" title="Sign-in and security" />
                <div className="ov-form-stack">
                  <p className="ov-muted-note">
                    Managed by OrkaAuth. Your password, two-factor authentication and terms live there, and changes
                    apply to every Orka app you use.
                  </p>
                  {orkaLinks ? (
                    <div className="ov-link-actions">
                      <Btn as="a" kind="outlined" icon="ui.key" href={orkaLinks.password}>
                        Change password
                      </Btn>
                      <Btn as="a" kind="outlined" icon="progress.shield" href={orkaLinks.mfa}>
                        Two-factor authentication
                      </Btn>
                      <Btn as="a" kind="text" icon="ui.grid" href={orkaLinks.home}>
                        Back to OrkaAuth
                      </Btn>
                    </div>
                  ) : (
                    <p className="ov-muted-note">The OrkaAuth address isn't configured. Ask an admin.</p>
                  )}
                </div>
              </section>
            )}
          </TabPanel>
        )}

        {tab === "security" && !orkaAuth && (
          <TabPanel idBase={TAB_BASE} value="security" className="ov-form-stack ov-tabpanel">
            <section className="ok-card">
              <Head icon="ui.key" title="Password" />
              <form onSubmit={handlePasswordSave} className="ov-form-stack ov-narrow-form">
                <InlineError text={passwordError} onDismiss={() => setPasswordError("")} />
                <Field
                  label="Current password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={passwordForm.current}
                  onChange={(e) => setPasswordForm({ ...passwordForm, current: e.target.value })}
                />
                <Field
                  label="New password"
                  type="password"
                  required
                  autoComplete="new-password"
                  hint="At least 8 characters."
                  value={passwordForm.new}
                  onChange={(e) => setPasswordForm({ ...passwordForm, new: e.target.value })}
                />
                <Field
                  label="Confirm new password"
                  type="password"
                  required
                  autoComplete="new-password"
                  value={passwordForm.confirm}
                  onChange={(e) => setPasswordForm({ ...passwordForm, confirm: e.target.value })}
                />
                <div>
                  <Btn kind="filled" type="submit" icon="ui.save" loading={passwordSaving}>
                    Update password
                  </Btn>
                </div>
              </form>
            </section>
            {mfaCard}
          </TabPanel>
        )}

        {tab === "discord" && isApprover && (
          <TabPanel idBase={TAB_BASE} value="discord" className="ov-form-stack ov-tabpanel">
            <section className="ok-card">
              <Head icon="object.connector" title="Link Discord" />
              <div className="ov-form-stack">
                <p className="ov-muted-note">
                  Linking Discord lets you approve or deny access requests straight from the Discord alert. Generate a
                  code, then run <code className="ov-code">/orkavault link &lt;code&gt;</code> in Discord within 10
                  minutes.
                </p>
                <InlineError text={discordError} onDismiss={() => setDiscordError("")} />
                {discordCode && (
                  <div className="ov-linkcode">
                    <span className="ov-linkcode-v">{discordCode}</span>
                    <span className="ov-sub">expires in 10 min</span>
                  </div>
                )}
                <div>
                  <Btn kind={discordCode ? "outlined" : "filled"} icon="ui.key" loading={discordCodeLoading} onClick={handleGenerateDiscordCode}>
                    {discordCode ? "Generate a new code" : "Generate link code"}
                  </Btn>
                </div>
              </div>
            </section>
          </TabPanel>
        )}

        {tab === "agreements" && (
          <TabPanel idBase={TAB_BASE} value="agreements" className="ov-form-stack ov-tabpanel">
            {/* The API only serves this after MFA setup (requireAuth's MFA allowlist). */}
            <MyAgreements />
          </TabPanel>
        )}
      </div>

      <Confirm
        open={!!revokeTarget}
        verb="Revoke"
        object={revokeTarget?.name || ""}
        text="That browser will be asked for an MFA code again at its next sign-in."
        keepLabel="Keep"
        icon="ui.trash"
        busy={revoking}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={handleRevokeDevice}
      />
    </div>
  );
}
