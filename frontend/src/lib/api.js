import axios from "axios";

// Standardize the API base URL (ensures /api is appended if omitted)
const rawBaseUrl = import.meta.env.VITE_API_URL || "http://localhost:5001";
export const API_BASE_URL = rawBaseUrl.endsWith("/api")
  ? rawBaseUrl
  : `${rawBaseUrl.replace(/\/$/, "")}/api`;

const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
});

// ── Sign-in mode (Phase 11c) ───────────────────────────────────────────────
// GET /auth/mode (read once by authContext) says whether OrkaAuth runs the
// sign-in. Held here so the interceptor below can follow it. Default off:
// the backend is the gate either way (a flag-on backend 404s the old routes).
let orkaAuthOn = false;
export const setOrkaAuthMode = (on) => {
  orkaAuthOn = Boolean(on);
};
export const isOrkaAuthMode = () => orkaAuthOn;

/** Full-page URL of a backend OrkaAuth route (login, stepup); never axios. */
export const orkaAuthUrl = (action, next = "/") =>
  `${API_BASE_URL}/auth/orkaauth/${action}?${new URLSearchParams({ next })}`;

// The packaged desktop app without a web URL routes via the #fragment
// (HashRouter under file://), so read and set the route there.
const hashRouted = () => window.location.protocol === "file:";

/** The app route (path + query) the user is on. */
export const currentRoute = () =>
  hashRouted() ? window.location.hash.slice(1) || "/" : `${window.location.pathname}${window.location.search}`;

/** Full navigation to an app route (leaves any in-memory state behind). */
export const goToRoute = (route) => {
  if (hashRouted()) window.location.hash = `#${route}`;
  else window.location.href = route;
};

// Pages that must stay reachable without a session.
const PUBLIC_ROUTES = ["/login", "/register", "/signed-out", "/no-access"];
export const isPublicRoute = (route) => {
  const path = route.split("?")[0];
  return PUBLIC_ROUTES.includes(path) || path.startsWith("/legal/");
};

// Auth is cookie-only: the access/refresh tokens are httpOnly cookies the
// browser attaches itself (withCredentials). Nothing auth-related is ever
// stored in localStorage or set as an Authorization header here.
//
// CSRF: the backend (middleware/csrf.ts) requires an X-CSRF-Token header on
// every non-GET request. The token comes from GET /auth/csrf and is held
// only in memory, fetched lazily on the first unsafe request.
const UNSAFE_METHODS = new Set(["post", "put", "patch", "delete"]);
let csrfToken = null;
let csrfPromise = null;

const fetchCsrfToken = () => {
  if (!csrfPromise) {
    csrfPromise = axios
      .get(`${API_BASE_URL}/auth/csrf`, { withCredentials: true })
      .then(({ data }) => {
        csrfToken = data.csrfToken;
        return csrfToken;
      })
      .finally(() => {
        csrfPromise = null;
      });
  }
  return csrfPromise;
};

const csrfHeaders = async () => ({ "X-CSRF-Token": csrfToken || (await fetchCsrfToken()) });

api.interceptors.request.use(
  async (config) => {
    if (UNSAFE_METHODS.has((config.method || "get").toLowerCase())) {
      config.headers = config.headers || {};
      config.headers["X-CSRF-Token"] = csrfToken || (await fetchCsrfToken());
    }
    return config;
  },
  (error) => Promise.reject(error),
);

// Response interceptor: re-fetch a stale CSRF token once, refresh the access
// cookie on 401.
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (
      error.response?.status === 403 &&
      error.response?.data?.code === "CSRF_INVALID" &&
      !originalRequest._csrfRetry
    ) {
      originalRequest._csrfRetry = true;
      csrfToken = null;
      return api(originalRequest);
    }

    // The backend enforces the policy gate (Terms / Privacy / System Use
    // Notice). If an admin published with "require re-acceptance" while this
    // tab was open, reload: /auth/me (always allowed) then reports
    // pendingAcceptances and ProtectedRoute shows the gate.
    if (error.response?.status === 403 && error.response?.data?.legalAcknowledgmentRequired) {
      window.location.reload();
      return Promise.reject(error);
    }

    if (orkaAuthOn) {
      const { status, data } = error.response || {};
      // Signed in to OrkaAuth but no OrkaVault role (GUIDE §2).
      if (status === 403 && data?.code === "orkaauth_no_access") {
        if (!isPublicRoute(currentRoute())) goToRoute("/no-access");
        return Promise.reject(error);
      }
      // Sensitive action needs a fresh TOTP (GUIDE §8): the portal asks for
      // it, then the sign-in restarts and returns here. The user repeats the
      // action; a POST is never replayed automatically.
      if (status === 403 && data?.error === "step_up") {
        window.location.assign(orkaAuthUrl("stepup", currentRoute()));
        return Promise.reject(error);
      }
      // No session: the backend already refreshes inside requireAuth, so a
      // 401 means sign in again. /login starts it.
      if (status === 401) {
        const route = currentRoute();
        if (!isPublicRoute(route)) goToRoute(`/login?${new URLSearchParams({ next: route })}`);
        return Promise.reject(error);
      }
      return Promise.reject(error);
    }

    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;

      try {
        // No body: the refreshToken cookie carries it. A new accessToken
        // cookie comes back, so the original request just needs re-sending.
        await axios.post(`${API_BASE_URL}/auth/refresh`, null, {
          withCredentials: true,
          headers: await csrfHeaders(),
        });
        return api(originalRequest);
      } catch (err) {
        // Public pages (sign-in, registration, /legal/*) must stay reachable
        // while logged out.
        if (!isPublicRoute(currentRoute())) goToRoute("/login");
        return Promise.reject(err);
      }
    }

    return Promise.reject(error);
  },
);

export default api;