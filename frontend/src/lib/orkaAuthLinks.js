/*
 * OrkaAuth portal links (Phase 11d). The single place that knows the portal's
 * account paths, so the avatar menu, Profile and the no-access pages agree.
 *
 * `portalUrl` comes from useAuth() (GET /auth/mode). Returns null when it is
 * missing or isn't an http(s) URL: callers then hide the links rather than
 * render broken hrefs.
 */
export function orkaAuthLinks(portalUrl) {
  if (typeof portalUrl !== "string" || !/^https?:\/\//i.test(portalUrl)) return null;
  const base = portalUrl.replace(/\/+$/, "");
  return {
    home: `${base}/`,
    password: `${base}/account/password`,
    mfa: `${base}/account/mfa`,
    approvals: `${base}/admin/approvals`,
    user: (id) => `${base}/admin/users/${encodeURIComponent(id)}`,
  };
}
