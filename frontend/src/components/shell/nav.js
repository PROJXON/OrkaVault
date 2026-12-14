// The sidebar's groups and items (Phase 7, DS V4). One list, read by
// Sidebar.jsx (what to show) and crumbs.js (what the path pill says), so the
// two can't drift. Role gating here is UX only: every route and endpoint
// enforces the real role server-side (CLAUDE.md).
import {
  Home,
  Key,
  FileText,
  LayoutGrid,
  CheckSquare,
  Folder,
  Contact,
  UserCog,
  FolderTree,
  Activity,
  Shield,
  Globe,
  Settings,
  Code2,
  ScrollText,
  HelpCircle,
} from "lucide-react";
import { DOC_POLICIES } from "../../pages/documentation/docsNav";

const ALL = ["USER", "MANAGER", "ADMIN"];
const STAFF = ["MANAGER", "ADMIN"];
const ADMIN = ["ADMIN"];

export const NAV_GROUPS = [
  {
    id: "workspace",
    kicker: "Workspace",
    items: [
      { id: "home", label: "Home", href: "/home", icon: Home, roles: ALL },
      { id: "vault", label: "Vault", href: "/vault", icon: Key, roles: ALL },
      { id: "requests", label: "My requests", href: "/requests", icon: FileText, roles: ["USER", "MANAGER"] },
    ],
  },
  {
    id: "manage",
    kicker: "Manage",
    items: [
      // Admin reports (Phase 10). Managers had only nav tiles here (the
      // data behind it, GET /api/directory, is ADMIN-only), so it's ADMIN now.
      { id: "manage", label: "Manage console", href: "/manage", icon: LayoutGrid, roles: ADMIN },
      { id: "approvals", label: "Approvals", href: "/approvals", icon: CheckSquare, roles: STAFF, count: "approvals", countTip: "pending access requests" },
      { id: "my-collections", label: "My collections", href: "/my-collections", icon: Folder, roles: ["MANAGER"] },
      { id: "users", label: "Users & roles", href: "/users", icon: UserCog, roles: ADMIN, classicOnly: true, count: "users", countTip: "registrations awaiting approval" },
      { id: "directory", label: "Directory", href: "/directory", icon: Contact, roles: ADMIN },
      { id: "collections", label: "Collections", href: "/collections", icon: FolderTree, roles: ADMIN },
      { id: "health", label: "Health audit", href: "/health", icon: Activity, roles: ADMIN },
      { id: "audit", label: "Audit log", href: "/audit", icon: Shield, roles: ADMIN },
      { id: "workspace-activity", label: "Workspace activity", href: "/workspace-activity", icon: Globe, roles: ADMIN },
      { id: "settings", label: "Settings", href: "/settings", icon: Settings, roles: ADMIN },
    ],
  },
  {
    id: "docs",
    kicker: "Documentation",
    foldedByDefault: true,
    items: [
      // GET /api/docs/rest-api enforces ADMIN.
      { id: "rest-api", label: "REST API", href: "/docs/api", icon: Code2, roles: ADMIN },
      {
        id: "policies",
        label: "Policies",
        href: "/docs/policies",
        icon: ScrollText,
        roles: ALL,
        children: DOC_POLICIES.map((p) => ({ id: p.page, label: p.label, href: `/docs/policies/${p.page}` })),
      },
      { id: "faqs", label: "FAQs", icon: HelpCircle, roles: ALL, disabled: true, comingSoon: true },
    ],
  },
];

export const isWithin = (pathname, href) => !!href && (pathname === href || pathname.startsWith(href + "/"));

/** The groups and items this role sees; empty groups are dropped. */
export function navFor(role, orkaAuth) {
  return NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((it) => it.roles.includes(role) && !(orkaAuth && it.classicOnly)),
  })).filter((g) => g.items.length > 0);
}

/** Does this group hold the current page (itself or a child)? */
export const groupHolds = (group, pathname) =>
  group.items.some((it) => isWithin(pathname, it.href) || it.children?.some((c) => isWithin(pathname, c.href)));
