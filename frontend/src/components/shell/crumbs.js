// The path pill (DS SHELL §2, Phase 7 §3): route → crumbs, each with its
// icon; the last crumb is ink. Built from nav.js so labels match the sidebar.
// A page can add one more crumb for what it has open (Vault / <entry name>)
// with useCrumbTail(label); the shell clears it when the page unmounts.
import { createContext, createElement, useContext, useEffect } from "react";
import { LayoutGrid, UserRound, BookOpen, ScrollText } from "lucide-react";
import { NAV_GROUPS, isWithin } from "./nav";

const CrumbTailContext = createContext(null);

export function CrumbTailProvider({ setTail, children }) {
  return createElement(CrumbTailContext.Provider, { value: setTail }, children);
}

/** Show `label` as the last crumb while the calling page is mounted. */
export function useCrumbTail(label) {
  const setTail = useContext(CrumbTailContext);
  useEffect(() => {
    if (!setTail) return undefined;
    setTail(label || null);
    return () => setTail(null);
  }, [setTail, label]);
}

const GROUP_ICON = { manage: LayoutGrid, docs: BookOpen };
const GROUP_LABEL = { manage: "Manage", docs: "Docs" };

/** [{ label, icon }] for this pathname, or [] when nothing matches. */
export function crumbsFor(pathname, tail) {
  let trail = [];
  if (pathname === "/profile") trail = [{ label: "Profile", icon: UserRound }];
  else if (pathname === "/docs") trail = [{ label: "Docs", icon: BookOpen }];
  else {
    for (const g of NAV_GROUPS) {
      for (const it of g.items) {
        const child = it.children?.find((c) => isWithin(pathname, c.href));
        if (!child && !isWithin(pathname, it.href)) continue;
        const head = GROUP_LABEL[g.id] ? [{ label: GROUP_LABEL[g.id], icon: GROUP_ICON[g.id] }] : [];
        trail = [...head, { label: it.label, icon: it.icon }];
        if (child) trail.push({ label: child.label, icon: ScrollText });
        break;
      }
      if (trail.length) break;
    }
  }
  // The page's own object (e.g. the selected Vault entry) carries no icon.
  if (tail && trail.length) trail = [...trail, { label: tail, icon: null }];
  return trail;
}
