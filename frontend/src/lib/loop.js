import { useEffect, useRef, useState } from "react";
import api from "./api";
import { NAV_BADGES_REFRESH_EVENT } from "./navBadges";
import { usePop } from "../components/kit";

/*
 * The Manager/Admin weekly loop (Phase 9, plan R7; PROGRESS-LAYER.md) on the
 * client: the sidebar ring. (No per-item nav checks: the user found them
 * cluttered, 2026-12-03.) The server decides every step
 * (GET /api/home/loop, real role and scope); this only shows it.
 *
 * Refreshes on navigation, on NAV_BADGES_REFRESH_EVENT (approve/deny etc.
 * already fire it) and when Home publishes a fresh copy (publishLoop), so the
 * ring moves as soon as the work is done.
 */
export const LOOP_EVENT = "orkavault:loop";

/** Home already has the loop in its payload: share it instead of refetching. */
export function publishLoop(loop) {
  window.dispatchEvent(new CustomEvent(LOOP_EVENT, { detail: { loop } }));
}

// "Week complete" pop badge: once per week per browser (functional storage,
// like the sidebar's fold state; holds only the week's date).
const WEEK_DONE_KEY = "orka.loop.weekDone";
function celebrateOnce(loop, pop) {
  if (!loop || loop.total === 0 || loop.done < loop.total) return;
  try {
    if (localStorage.getItem(WEEK_DONE_KEY) === loop.weekStart) return;
    localStorage.setItem(WEEK_DONE_KEY, loop.weekStart);
  } catch {
    return; // storage blocked: skip the badge rather than show it on every page
  }
  pop("Week complete", { icon: "progress.badge" });
}

/** The loop for the signed-in Manager/Admin (null otherwise or until loaded). */
export function useLoop(enabled, pathname) {
  const [loop, setLoop] = useState(null);
  const pop = usePop();
  const popRef = useRef(pop);
  popRef.current = pop;

  useEffect(() => {
    if (!enabled) {
      setLoop(null);
      return undefined;
    }
    let cancelled = false;
    const apply = (l) => {
      if (cancelled) return;
      setLoop(l || null);
      celebrateOnce(l, popRef.current);
    };
    const load = async () => {
      try {
        const res = await api.get("/home/loop");
        apply(res.data.loop);
      } catch {
        // keep the last value; the ring is a convenience, not a gate
      }
    };
    const onPublished = (e) => apply(e.detail?.loop);
    load();
    window.addEventListener(NAV_BADGES_REFRESH_EVENT, load);
    window.addEventListener(LOOP_EVENT, onPublished);
    return () => {
      cancelled = true;
      window.removeEventListener(NAV_BADGES_REFRESH_EVENT, load);
      window.removeEventListener(LOOP_EVENT, onPublished);
    };
  }, [enabled, pathname]);

  return loop;
}
