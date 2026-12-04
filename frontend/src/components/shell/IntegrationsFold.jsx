import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Globe, Webhook, MessagesSquare, Code2 } from "lucide-react";
import api from "../../lib/api";
import { AppMark, Icon } from "../kit";

/*
 * Sidebar bottom: "OS Integrations ›" (DS V5, D15; plan Phase 7 §5). ADMIN
 * only; the caller decides. Real connections only, from
 * GET /api/integrations-status (booleans, never URLs). Each row opens the
 * place it's configured. Folds from its head like the DS's .foot-fold.
 */
const ROWS = [
  { key: "workspace", name: "Google Workspace", icon: Globe, to: "/workspace-activity" },
  { key: "discord", name: "Discord alerts", icon: Webhook, to: "/settings?tab=alerts" },
  { key: "gchat", name: "Google Chat alerts", icon: MessagesSquare, to: "/settings?tab=alerts" },
  { key: "externalAuditApi", name: "Audit log API", icon: Code2, to: "/settings?tab=integrations" },
];
const WORD = { ok: "Connected", warn: "Needs attention", off: "Not connected" };
const OPEN_KEY = "orka.nav.integrations";

export default function IntegrationsFold({ onNavigate }) {
  const navigate = useNavigate();
  const [status, setStatus] = useState(null);
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(OPEN_KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    let cancelled = false;
    api
      .get("/integrations-status")
      .then(({ data }) => !cancelled && setStatus(data))
      .catch(() => {}); // the row just stays without dots
    return () => {
      cancelled = true;
    };
  }, []);

  const toggle = () =>
    setOpen((o) => {
      try {
        localStorage.setItem(OPEN_KEY, o ? "0" : "1");
      } catch {
        // storage blocked: the fold still works for this page view
      }
      return !o;
    });

  const states = status ? ROWS.map((r) => status[r.key] || "off") : [];
  const summary = states.includes("warn") ? "warn" : states.includes("ok") ? "ok" : "off";

  return (
    <div className="foot-fold" data-closed={!open}>
      <button
        type="button"
        className="foot-head"
        aria-expanded={open}
        onClick={toggle}
        data-tip-collapsed="OS Integrations"
      >
        <AppMark app="orca" size="sm" label="" />
        <span className="lbl">OS Integrations</span>
        {status && (
          <span className="dots">
            <i data-st={summary} />
          </span>
        )}
        <Icon name="ui.chev-right" size={14} className="chev" />
      </button>
      {open && (
        <div className="foot-list">
          {ROWS.map((r) => {
            const st = status?.[r.key] || "off";
            return (
              <button
                key={r.key}
                type="button"
                className="foot-row"
                aria-label={`${r.name}: ${status ? WORD[st] : "checking"}`}
                onClick={() => {
                  navigate(r.to);
                  onNavigate?.();
                }}
              >
                <Icon name={r.icon} size={16} />
                <span className="lbl">{r.name}</span>
                {status && <i className="st" data-st={st} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
