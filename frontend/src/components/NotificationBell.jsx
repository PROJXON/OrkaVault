import React, { useState, useEffect, useRef } from "react";
import { format } from "date-fns";
import { useNavigate } from "react-router-dom";
import api, { API_BASE_URL } from "../lib/api";
import { Icon, IconBtn, Btn, ChipIcon, Popout, Empty } from "./kit";

// Presentation only (Phase 7): the chip icon + tone per notification type.
const notifLook = (type) => {
  switch (type) {
    case "ACCESS_REQUEST":
      return { icon: "ui.inbox", tone: "brand" };
    case "ACCESS_APPROVED":
    case "REGISTRATION_APPROVED":
      return { icon: "status.check", tone: "success" };
    case "ACCESS_DENIED":
    case "ACCESS_APPROVAL_EXPIRED":
      return { icon: "ui.close", tone: "error" };
    case "AUTH_IP_BLOCKED":
      return { icon: "progress.shield", tone: "error" };
    case "PASSWORD_WEAK":
    case "OFFBOARDING_ALERT":
    case "API_KEY_ALERT":
    case "ROTATION_DUE":
      return { icon: "ui.lock", tone: "warning" };
    default:
      return { icon: "ui.bell", tone: "neutral" };
  }
};

// Map notification types to the page where the admin/user should go
const getNotifRoute = (type) => {
  switch (type) {
    case "ACCESS_REQUEST":
      return "/approvals";
    case "ACCESS_APPROVED":
    case "ACCESS_DENIED":
    case "ACCESS_APPROVAL_EXPIRED":
      return "/vault";
    case "NEW_ENTRY_QA":
      return "/vault";
    case "PASSWORD_WEAK":
      return "/health";
    case "OFFBOARDING_ALERT":
      return "/users";
    case "API_KEY_ALERT":
      return "/settings?tab=integrations";
    case "AUTH_IP_BLOCKED":
      return "/settings?tab=policies";
    // ROTATION_DUE and REGISTRATION_APPROVED will return null to trigger the popup modal
    default:
      return null;
  }
};

// Must match the toast's CSS transition duration below, or dismissToast
// removes the element from the DOM before its fade-out finishes playing.
const TOAST_FADE_MS = 250;

export default function NotificationBell() {
  const [notifications, setNotifications] = useState([]);
  const [isOpen, setIsOpen] = useState(false);
  const [selectedNotif, setSelectedNotif] = useState(null);
  // In-app toasts — the guaranteed-visible half of "pop up on approval".
  // The native OS Notification below depends on browser/OS permission state
  // (and, on Windows/Electron, an AppUserModelID — see main.cjs) that can
  // silently be denied or dropped with no error; this doesn't, so it's the
  // primary way the user actually sees "approved" happen live.
  const [toasts, setToasts] = useState([]);
  const containerRef = useRef(null);
  const navigate = useNavigate();
  // null until the first fetch resolves — used to tell "already had this
  // notification" apart from "brand new since last poll" so we don't toast/
  // popup a user's entire pre-existing notification backlog on load.
  const knownIdsRef = useRef(null);

  useEffect(() => {
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }
  }, []);

  const dismissToast = (id) => {
    // Flip to "leaving" first so the fade-out transition actually plays,
    // then drop it from the array once the transition finishes.
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, phase: "leaving" } : t)));
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), TOAST_FADE_MS);
  };

  const announceApproval = (n) => {
    setToasts((prev) => [...prev, { ...n, phase: "entering" }]);
    // Flip to "visible" on the next frame so the opacity/transform change
    // from the "entering" styles is a transition, not an instant jump.
    requestAnimationFrame(() => {
      setToasts((prev) => prev.map((t) => (t.id === n.id ? { ...t, phase: "visible" } : t)));
    });
    setTimeout(() => dismissToast(n.id), 6000);

    if ("Notification" in window && Notification.permission === "granted") {
      const popup = new Notification(n.title, { body: n.body });
      popup.onclick = () => {
        window.focus();
        navigate("/vault");
      };
    }
  };

  const fetchNotifications = async () => {
    try {
      const { data } = await api.get("/notifications");

      // knownIdsRef is null only before the very first fetch — skip
      // announcing on that pass so we don't replay a user's entire
      // pre-existing backlog as "new" on page load. On every pass after,
      // this is just the fallback path for a notification that arrived
      // while the SSE stream below was disconnected/reconnecting; the live
      // push is the fast path.
      if (knownIdsRef.current) {
        data
          .filter((n) => n.type === "ACCESS_APPROVED" && !knownIdsRef.current.has(n.id))
          .forEach(announceApproval);
      }
      knownIdsRef.current = new Set(data.map((n) => n.id));

      setNotifications(data);
    } catch (e) {
      console.error("Failed to fetch notifications");
    }
  };

  useEffect(() => {
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 60000);
    return () => clearInterval(interval);
  }, []);

  // Live push: an open SSE connection per logged-in tab, fed by
  // services/sseHub.ts on the backend whenever notifyUser() fires (e.g. an
  // admin approving a request). This is what makes the toast/popup appear
  // the instant it's approved instead of waiting for the 60s poll above —
  // that poll now only matters as a fallback while this connection is down/
  // reconnecting. Authenticated by the httpOnly accessToken cookie
  // (withCredentials), never a query-string token. See the route's comment
  // in backend/src/routes/misc.ts. Auth is only checked at connect time; if
  // the connection drops after the access cookie expired, the reconnect gets
  // a 401 and EventSource gives up, leaving the 60s poll above (which
  // refreshes the cookie) as the fallback until the next reload.
  useEffect(() => {
    if (typeof EventSource === "undefined") return;

    const es = new EventSource(`${API_BASE_URL}/notifications/stream`, { withCredentials: true });
    es.onerror = () => {
      // EventSource retries on its own; this just makes a stuck/misconfigured
      // connection (bad CORS, backend down, etc.) visible in devtools instead
      // of silently doing nothing.
      console.warn("[NotificationBell] SSE connection error — browser will auto-retry.");
    };
    es.onmessage = (e) => {
      let notif;
      try {
        notif = JSON.parse(e.data);
      } catch {
        return;
      }
      knownIdsRef.current?.add(notif.id);
      setNotifications((prev) => (prev.some((n) => n.id === notif.id) ? prev : [notif, ...prev]));
      if (notif.type === "ACCESS_APPROVED") announceApproval(notif);
    };

    return () => es.close();
  }, []);

  // Close dropdown when clicking anywhere outside the bell component
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleNotifClick = async (notif) => {
    // Optimistic UI update
    setNotifications(
      notifications.map((n) => (n.id === notif.id ? { ...n, read: true } : n)),
    );
    try {
      await api.patch(`/notifications/${notif.id}/read`);
    } catch (e) {
      console.error("Failed to mark as read", e);
    }

    // Navigate to the relevant page OR open modal if no route
    const route = getNotifRoute(notif.type);
    setIsOpen(false);
    if (route) {
      navigate(route);
    } else {
      setSelectedNotif(notif);
    }
  };

  const markAllRead = async () => {
    // Optimistic UI update
    setNotifications(notifications.map((n) => ({ ...n, read: true })));
    try {
      await api.patch("/notifications/read-all");
    } catch (e) {
      console.error("Failed to mark all as read", e);
    }
  };

  // Phase 7 restyle (DS SHELL §2 "Alerts"): the bell in the top cluster with
  // a red count, alerts as a raised list (blue dot unread, green once seen).
  // Everything above this line is the unchanged fetch / SSE / poll logic.
  return (
    <div className="ok-anchor" ref={containerRef}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="iconbtn bell"
        aria-label={`Alerts${unreadCount ? `, ${unreadCount} unread` : ""}`}
        aria-haspopup="true"
        aria-expanded={isOpen}
        data-tip="Alerts"
      >
        <Icon name="ui.bell" size={18} />
        {unreadCount > 0 && <span className="badge-red ok-breathe">{unreadCount > 9 ? "9+" : unreadCount}</span>}
      </button>

      {isOpen && (
        <div className="ok-menu right ok-alerts">
          <div className="ov-alerts-head">
            <span className="ok-kicker">Alerts</span>
            {unreadCount > 0 && (
              <Btn kind="text" size="sm" onClick={markAllRead}>
                Mark all read
              </Btn>
            )}
          </div>
          <div className="ov-alerts-list scroll-area">
            {notifications.length === 0 ? (
              <Empty icon="ui.bell" text="No alerts. New ones land here." />
            ) : (
              notifications.map((notif) => {
                const hasRoute = !!getNotifRoute(notif.type);
                const look = notifLook(notif.type);
                return (
                  <button
                    type="button"
                    key={notif.id}
                    onClick={() => handleNotifClick(notif)}
                    className="ok-alert"
                    data-seen={!!notif.read}
                  >
                    <span className="seen" role="img" aria-label={notif.read ? "Seen" : "Unread"} />
                    <ChipIcon icon={look.icon} tone={look.tone} />
                    <span className="ok-grow min-w-0">
                      <span className="t ok-ell" style={{ display: "block" }}>{notif.title}</span>
                      <span className="ov-alert-body">{notif.body}</span>
                      <span className="w">
                        {format(new Date(notif.createdAt), "MMM d, h:mm a")}
                        {hasRoute && " · View"}
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      <Popout
        open={!!selectedNotif}
        onClose={() => setSelectedNotif(null)}
        title={selectedNotif?.title || ""}
        hint={selectedNotif ? format(new Date(selectedNotif.createdAt), "MMMM d, yyyy 'at' h:mm a") : undefined}
        icon={selectedNotif ? notifLook(selectedNotif.type).icon : "ui.bell"}
        tone={selectedNotif ? notifLook(selectedNotif.type).tone : "brand"}
        action="Close"
        closeOnly
      >
        <p className="whitespace-pre-wrap" style={{ margin: 0, fontSize: "var(--fs-sm)", color: "var(--text-secondary)" }}>
          {selectedNotif?.body}
        </p>
      </Popout>

      {toasts.length > 0 && (
        // Anchored to the bell itself (same spot the Alerts dropdown opens
        // from, via .ok-anchor's position:relative on the wrapper), not
        // a viewport corner — so it visibly comes from the bell icon.
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 8px)",
            right: 0,
            zIndex: "var(--z-popover)",
            display: "flex",
            flexDirection: "column",
            gap: 8,
            width: 320,
            maxWidth: "calc(100vw - 24px)",
          }}
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              onClick={() => {
                dismissToast(t.id);
                navigate("/vault");
              }}
              className="ov-bell-toast"
              style={{
                cursor: "pointer",
                background: "var(--bg-surface-raised)",
                border: "1px solid var(--hairline)",
                borderRadius: "var(--radius-md)",
                boxShadow: "var(--shadow-pop)",
                padding: 12,
                display: "flex",
                gap: 8,
                alignItems: "flex-start",
                opacity: t.phase === "visible" ? 1 : 0,
                transform: t.phase === "visible" ? "translateY(0)" : "translateY(-6px)",
                transition: `opacity ${TOAST_FADE_MS}ms ease, transform ${TOAST_FADE_MS}ms ease`,
              }}
            >
              <ChipIcon icon="status.check" tone="success" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>{t.title}</p>
                <p className="text-sm mt-1" style={{ color: "var(--text-secondary)" }}>{t.body}</p>
              </div>
              <IconBtn
                icon="ui.close"
                label="Dismiss"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  dismissToast(t.id);
                }}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
