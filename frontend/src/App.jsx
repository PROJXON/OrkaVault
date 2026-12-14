import React from "react";
import {
  BrowserRouter,
  HashRouter,
  Routes,
  Route,
  Navigate,
} from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/authContext";
import { ContentProvider } from "./lib/content";
import ConsentBanner from "./components/ConsentBanner";
import SystemUseNotice from "./components/SystemUseNotice";
import Login from "./pages/Login";
import Register from "./pages/Register";
import SignedOut from "./pages/SignedOut";
import NoAccess from "./pages/NoAccess";
import LegalPage from "./pages/legal/LegalPage";
import { LegalVersionList, LegalVersionView } from "./pages/legal/LegalVersions";
import DashboardLayout from "./components/DashboardLayout";
import Home from "./pages/Home";
import Vault from "./pages/Vault";
import Requests from "./pages/Requests";
import Approvals from "./pages/Approvals";
import Users from "./pages/Users";
import Audit from "./pages/Audit";
import WorkspaceActivity from "./pages/WorkspaceActivity";
import Health from "./pages/Health";
import Settings from "./pages/Settings";
import Directory from "./pages/Directory";
import Profile from "./pages/Profile";
import Collections from "./pages/Collections";
import ManagerCollections from "./pages/ManagerCollections";
import ManageConsole from "./pages/ManageConsole";
import DocsHome from "./pages/documentation/DocsHome";
import RestApiDocs from "./pages/documentation/RestApiDocs";
import PoliciesIndex from "./pages/documentation/PoliciesIndex";
import PolicyDoc from "./pages/documentation/PolicyDoc";
import { PopProvider, ConfirmProvider, TooltipLayer } from "./components/kit";

import { useLocation } from "react-router-dom";

// Kit gallery (Phase 6 §3): dev builds only. In a production build
// import.meta.env.DEV is the literal `false`, so the route and this dynamic
// import are dropped and KitGallery never reaches the bundle.
const KitGallery = import.meta.env.DEV ? React.lazy(() => import("./pages/KitGallery")) : null;

const ProtectedRoute = ({ children, allowedRoles }) => {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading)
    return (
      <div className="min-h-screen flex items-center justify-center">
        Loading...
      </div>
    );
  // `from`: OrkaAuth sign-in (Phase 11c) returns the user here afterwards.
  if (!user) return <Navigate to="/login" state={{ from: `${location.pathname}${location.search}` }} />;

  // Policy gate (NEW-FEAT §3.2, Phase 4b): Terms / Privacy / System Use
  // Notice that are new to the user or re-published with re-acceptance.
  // Must come before the MFA redirect so a new user acknowledges first.
  // pendingAcceptances comes from the real user record; a viewAsRole
  // preview only swaps `role`.
  if (user.pendingAcceptances?.length) {
    return <SystemUseNotice pending={user.pendingAcceptances} />;
  }

  // Force MFA setup redirect (also when an admin required a new enrollment)
  if ((!user.mfaEnabled || user.mfaResetRequired) && location.pathname !== "/profile") {
    return <Navigate to="/profile" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role))
    return <Navigate to="/home" />;

  return children;
};

// Local-sign-in-only screens (Register): with OrkaAuth on (Phase 11c) the
// backend route is gone and accounts come from OrkaAuth, so send to /login.
const ClassicSignInOnly = ({ children, orkaAuthPath = "/login" }) => {
  const { loading, orkaAuth } = useAuth();
  if (loading) return null;
  return orkaAuth ? <Navigate to={orkaAuthPath} replace /> : children;
};

const AppRoutes = () => {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        path="/register"
        element={
          <ClassicSignInOnly>
            <Register />
          </ClassicSignInOnly>
        }
      />
      {/* OrkaAuth landing pages (Phase 11c): the backend redirects here. */}
      <Route path="/signed-out" element={<SignedOut />} />
      <Route path="/no-access" element={<NoAccess />} />
      <Route path="/legal/:page" element={<LegalPage />} />
      <Route path="/legal/:page/versions" element={<LegalVersionList />} />
      <Route path="/legal/:page/versions/:version" element={<LegalVersionView />} />
      {import.meta.env.DEV && (
        <Route
          path="/dev/kit"
          element={
            <React.Suspense fallback={null}>
              <KitGallery />
            </React.Suspense>
          }
        />
      )}

      <Route
        path="/"
        element={
          <ProtectedRoute>
            <DashboardLayout />
          </ProtectedRoute>
        }
      >
        {/* Home is the landing page for every role (Phase 9): sign-in,
            registration and the policy/MFA gates all continue to "/". */}
        <Route index element={<Navigate to="/home" replace />} />
        <Route path="home" element={<Home />} />
        <Route path="vault" element={<Vault />} />
        <Route path="requests" element={<Requests />} />
        <Route path="profile" element={<Profile />} />

        {/* Documentation (Phase 4d). /docs/api is ADMIN only: RestApiDocs shows
            "Admins only" to other roles (UX, instead of a silent redirect) and
            the real gate is GET /api/docs/rest-api. */}
        <Route path="docs" element={<DocsHome />} />
        <Route path="docs/api" element={<RestApiDocs />} />
        <Route path="docs/policies" element={<PoliciesIndex />} />
        <Route path="docs/policies/:page" element={<PolicyDoc />} />

        {/* MANAGER & ADMIN routes (the Manage console is ADMIN-only since Phase 10) */}
        <Route
          path="manage"
          element={
            <ProtectedRoute allowedRoles={["ADMIN"]}>
              <ManageConsole />
            </ProtectedRoute>
          }
        />
        <Route
          path="approvals"
          element={
            <ProtectedRoute allowedRoles={["MANAGER", "ADMIN"]}>
              <Approvals />
            </ProtectedRoute>
          }
        />
        <Route
          path="my-collections"
          element={
            <ProtectedRoute allowedRoles={["MANAGER"]}>
              <ManagerCollections />
            </ProtectedRoute>
          }
        />

        {/* ADMIN ONLY routes */}
        <Route
          path="directory"
          element={
            <ProtectedRoute allowedRoles={["ADMIN"]}>
              <Directory />
            </ProtectedRoute>
          }
        />
        <Route
          path="users"
          element={
            <ProtectedRoute allowedRoles={["ADMIN"]}>
              <ClassicSignInOnly orkaAuthPath="/directory">
                <Users />
              </ClassicSignInOnly>
            </ProtectedRoute>
          }
        />
        <Route
          path="collections"
          element={
            <ProtectedRoute allowedRoles={["ADMIN"]}>
              <Collections />
            </ProtectedRoute>
          }
        />
        <Route
          path="audit"
          element={
            <ProtectedRoute allowedRoles={["ADMIN"]}>
              <Audit />
            </ProtectedRoute>
          }
        />
        <Route
          path="workspace-activity"
          element={
            <ProtectedRoute allowedRoles={["ADMIN"]}>
              <WorkspaceActivity />
            </ProtectedRoute>
          }
        />
        <Route
          path="health"
          element={
            <ProtectedRoute allowedRoles={["ADMIN"]}>
              <Health />
            </ProtectedRoute>
          }
        />
        <Route
          path="settings"
          element={
            <ProtectedRoute allowedRoles={["ADMIN"]}>
              <Settings />
            </ProtectedRoute>
          }
        />
      </Route>
    </Routes>
  );
};

// The packaged desktop app loads dist/index.html from file://, where the
// path is the file's location on disk and no server can fall back to
// index.html for /vault, /legal/terms, etc. Route via the #fragment there.
const Router = window.location.protocol === "file:" ? HashRouter : BrowserRouter;

// ConsentBanner sits inside the router so its legal links can navigate.
// ContentProvider serves the published policy/banner text (Phase 4b).
// Kit (Phase 6): PopProvider = usePop() pop badges; ConfirmProvider =
// useConfirm() destructive confirms; TooltipLayer = every data-tip tooltip.
const App = () => (
  <AuthProvider>
    <ContentProvider>
      <PopProvider>
        <ConfirmProvider>
          <Router>
            <TooltipLayer />
            <ConsentBanner />
            <AppRoutes />
          </Router>
        </ConfirmProvider>
      </PopProvider>
    </ContentProvider>
  </AuthProvider>
);

export default App;
