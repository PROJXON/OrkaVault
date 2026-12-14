/**
 * Home page data (Phase 9): GET /api/home and GET /api/home/loop.
 *
 * Everything here is read-only except the LoopProgress insert (the weekly
 * Manager/Admin loop, PROGRESS-LAYER.md), so no AuditLog row is written.
 *
 * SCOPE RULES (ARCHITECTURE §2):
 * - Always the REAL role (req.user.role from requireAuth), never the
 *   frontend's view-as preview.
 * - "Mine" sections filter by the caller's own id.
 * - MANAGER numbers are limited to Accounts in the caller's managed
 *   Collections (an Account without a Collection is out of scope, the same
 *   rule as isAccountInManagerScope / staffRequestScope). ADMIN is unlimited.
 * - Never returns secrets, other users' reveal history, or requester names.
 */
import { prisma, Prisma } from "../lib/prismaClient";
import type { AuthenticatedRequest } from "../middleware/auth";
import { ORKAAUTH_ENABLED } from "../config/orkaauth";

export type HomeUser = NonNullable<AuthenticatedRequest["user"]>;

const DAY = 24 * 60 * 60 * 1000;
const REVEAL_ACTIONS = ["PASSWORD_REVEALED", "OTP_REVEALED"];
const MOST_ACCESSED_DAYS = 90;
const MOST_ACCESSED_MAX = 6;
const STATS_DAYS = 30;
// Upper bound on rows read for the 30-day approval stats (computed in JS).
const STATS_ROW_CAP = 5000;

const isStaff = (u: HomeUser) => u.role === "MANAGER" || u.role === "ADMIN";
const managedIds = (u: HomeUser) => (u.managedCollections || []).map((c: any) => c.id as string);

/** Accounts this Manager/Admin answers for. null for USER. */
function accountScope(u: HomeUser): Prisma.AccountWhereInput | null {
  if (u.role === "ADMIN") return {};
  if (u.role === "MANAGER") return { collectionId: { in: managedIds(u) } };
  return null;
}

/** AccessRequests on those Accounts (same shape as routes/requests.ts staffRequestScope). */
function requestScope(u: HomeUser): Prisma.AccessRequestWhereInput {
  return u.role === "MANAGER" ? { account: { collectionId: { in: managedIds(u) } } } : {};
}

/** Monday 00:00 UTC of the week holding `now` (the loop's week). */
export function weekStartUtc(now = new Date()): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

// ─── Scope counts (Needs you + the loop conditions) ────────────────────────

interface ScopeCounts {
  pendingApprovals: number;
  oldestPending: { requestId: string; accountName: string; submittedAt: Date } | null;
  rotationsOverdue: number;
  weakLogins: number;
  collections: number;
}

async function scopeCounts(u: HomeUser, now: Date): Promise<ScopeCounts | null> {
  const scope = accountScope(u);
  if (!scope) return null;
  const logins: Prisma.AccountWhereInput = { ...scope, entryType: "LOGIN", qaStatus: "APPROVED" };
  const reqWhere: Prisma.AccessRequestWhereInput = { ...requestScope(u), status: "PENDING" };
  const [pendingApprovals, oldest, rotationsOverdue, weakLogins, collections] = await Promise.all([
    prisma.accessRequest.count({ where: reqWhere }),
    prisma.accessRequest.findFirst({
      where: reqWhere,
      orderBy: { submittedAt: "asc" },
      select: { id: true, submittedAt: true, account: { select: { name: true } } },
    }),
    prisma.account.count({ where: { ...logins, nextRotationDue: { lte: now } } }),
    prisma.account.count({ where: { ...logins, healthLabel: "WEAK" } }),
    u.role === "ADMIN" ? prisma.collection.count() : Promise.resolve(managedIds(u).length),
  ]);
  return {
    pendingApprovals,
    oldestPending: oldest ? { requestId: oldest.id, accountName: oldest.account.name, submittedAt: oldest.submittedAt } : null,
    rotationsOverdue,
    weakLogins,
    collections,
  };
}

const unreviewedAlertCount = () => prisma.workspaceActivityEvent.count({ where: { flagged: true, reviewedAt: null } });

// ─── The weekly loop (MANAGER/ADMIN, plan R7) ──────────────────────────────

const LOOP_STEPS = [
  { id: "APPROVALS", label: "Approvals cleared", verb: "Approve", adminOnly: false },
  { id: "ROTATIONS", label: "Rotations current", verb: "Rotate", adminOnly: false },
  { id: "WEAK", label: "Weak passwords fixed", verb: "Fix", adminOnly: false },
  { id: "ALERTS", label: "Workspace alerts reviewed", verb: "Review", adminOnly: true },
] as const;

export interface LoopState {
  weekStart: string;
  done: number;
  total: number;
  chain: string;
  steps: { id: string; label: string; done: boolean; doneAt: string | null }[];
}

/**
 * Checks each step for the caller's scope and records the first time it's
 * true this week; a recorded step stays done for the rest of the week (it
 * never un-checks when new work arrives). null for USER, and for a MANAGER
 * with no Collections (nothing to clear, so no ring).
 */
export async function evaluateLoop(
  u: HomeUser,
  now = new Date(),
  counts?: ScopeCounts | null,
  alerts?: number,
): Promise<LoopState | null> {
  if (!isStaff(u)) return null;
  if (u.role === "MANAGER" && managedIds(u).length === 0) return null;
  const c = counts ?? (await scopeCounts(u, now));
  if (!c) return null;
  const isAdmin = u.role === "ADMIN";
  const openAlerts = isAdmin ? alerts ?? (await unreviewedAlertCount()) : 0;
  const steps = LOOP_STEPS.filter((s) => isAdmin || !s.adminOnly);
  const cond: Record<string, boolean> = {
    APPROVALS: c.pendingApprovals === 0,
    ROTATIONS: c.rotationsOverdue === 0,
    WEAK: c.weakLogins === 0,
    ALERTS: openAlerts === 0,
  };

  const weekStart = weekStartUtc(now);
  const trueNow = steps.filter((s) => cond[s.id]).map((s) => s.id);
  if (trueNow.length) {
    await prisma.loopProgress.createMany({
      data: trueNow.map((step) => ({ userId: u.id, weekStart, step })),
      skipDuplicates: true,
    });
  }
  const rows = await prisma.loopProgress.findMany({
    where: { userId: u.id, weekStart },
    select: { step: true, doneAt: true },
  });
  const doneAt = new Map(rows.map((r) => [r.step, r.doneAt]));
  const out = steps.map((s) => ({
    id: s.id,
    label: s.label,
    done: doneAt.has(s.id),
    doneAt: doneAt.get(s.id)?.toISOString() ?? null,
  }));
  return {
    weekStart: weekStart.toISOString().slice(0, 10),
    done: out.filter((s) => s.done).length,
    total: out.length,
    chain: steps.map((s) => s.verb).join(" → "),
    steps: out,
  };
}

// ─── Mine: most accessed, requests, grants ─────────────────────────────────

async function mostAccessed(u: HomeUser, now: Date) {
  const groups = await prisma.auditLog.groupBy({
    by: ["accountId"],
    where: {
      userId: u.id,
      action: { in: REVEAL_ACTIONS },
      timestamp: { gte: new Date(now.getTime() - MOST_ACCESSED_DAYS * DAY) },
      accountId: { not: null },
    },
    _count: { accountId: true },
    _max: { timestamp: true },
    orderBy: { _count: { accountId: "desc" } },
    take: MOST_ACCESSED_MAX * 3,
  });
  const ids = groups.map((g) => g.accountId).filter((id): id is string => !!id);
  if (!ids.length) return [];
  // Only entries the caller can still list (GET /api/accounts shows every
  // APPROVED account to every role), so a deleted or un-approved entry's
  // name never comes back from here.
  const accounts = await prisma.account.findMany({
    where: { id: { in: ids }, qaStatus: "APPROVED" },
    select: { id: true, name: true, entryType: true, platformType: true, healthLabel: true, healthScore: true },
  });
  const byId = new Map(accounts.map((a) => [a.id, a]));
  return groups
    .filter((g) => g.accountId && byId.has(g.accountId))
    .slice(0, MOST_ACCESSED_MAX)
    .map((g) => ({ ...byId.get(g.accountId!)!, count: g._count.accountId, lastAt: g._max.timestamp }));
}

async function myRequestsAndGrants(u: HomeUser, now: Date) {
  const [requests, grants] = await Promise.all([
    prisma.accessRequest.findMany({
      where: { requesterId: u.id },
      orderBy: { submittedAt: "desc" },
      take: 60,
      select: {
        id: true,
        status: true,
        requestType: true,
        submittedAt: true,
        actionedAt: true,
        account: { select: { id: true, name: true, entryType: true } },
      },
    }),
    prisma.accessGrant.findMany({
      where: { userId: u.id, active: true, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      select: {
        accountId: true,
        expiresAt: true,
        firstRevealedAt: true,
        accessType: true,
        account: { select: { id: true, name: true, entryType: true } },
      },
    }),
  ]);

  const grantByAccount = new Map(grants.map((g) => [g.accountId, g]));
  const seenApproved = new Set<string>();
  const current: any[] = [];
  const past: any[] = [];
  for (const r of requests) {
    const base = {
      id: r.id,
      status: r.status,
      requestType: r.requestType,
      submittedAt: r.submittedAt,
      actionedAt: r.actionedAt,
      account: r.account,
    };
    if (r.status === "PENDING") {
      current.push(base);
    } else if (r.status === "APPROVED" && !seenApproved.has(r.account.id) && grantByAccount.has(r.account.id)) {
      // The newest approval for an entry owns its live grant.
      seenApproved.add(r.account.id);
      const g = grantByAccount.get(r.account.id)!;
      current.push({ ...base, grant: { expiresAt: g.expiresAt, firstRevealedAt: g.firstRevealedAt, accessType: g.accessType } });
    } else {
      if (r.status === "APPROVED") seenApproved.add(r.account.id);
      if (past.length < 10) past.push({ ...base, outcome: r.status === "DENIED" ? "DENIED" : "ENDED" });
    }
  }
  return { current, past, grants };
}

// ─── Staff: approval stats (last 30 days) ──────────────────────────────────

async function approvalStats(u: HomeUser, now: Date) {
  const since = new Date(now.getTime() - STATS_DAYS * DAY);
  const isAdmin = u.role === "ADMIN";
  const [received, mine, decided] = await Promise.all([
    prisma.accessRequest.findMany({
      where: { ...requestScope(u), submittedAt: { gte: since } },
      select: { status: true, requestType: true, accountId: true },
      take: STATS_ROW_CAP,
    }),
    prisma.accessRequest.findMany({
      where: { actionedBy: u.id, actionedAt: { gte: since } },
      select: { status: true, submittedAt: true, actionedAt: true },
      take: STATS_ROW_CAP,
    }),
    isAdmin
      ? prisma.accessRequest.findMany({
          where: { actionedBy: { not: null }, actionedAt: { gte: since } },
          select: { actionedBy: true, submittedAt: true, actionedAt: true },
          take: STATS_ROW_CAP,
        })
      : Promise.resolve([]),
  ]);

  const minutes = (r: { submittedAt: Date; actionedAt: Date | null }) =>
    Math.max(0, Math.round(((r.actionedAt?.getTime() ?? 0) - r.submittedAt.getTime()) / 60000));

  const byType = { VIEW_90S: 0, TEMP_24H: 0, ONGOING: 0 } as Record<string, number>;
  const perAccount = new Map<string, number>();
  let approved = 0;
  let denied = 0;
  for (const r of received) {
    byType[r.requestType] = (byType[r.requestType] || 0) + 1;
    perAccount.set(r.accountId, (perAccount.get(r.accountId) || 0) + 1);
    if (r.status === "APPROVED") approved++;
    else if (r.status === "DENIED") denied++;
  }
  const topIds = [...perAccount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const topAccounts = topIds.length
    ? await prisma.account.findMany({ where: { id: { in: topIds.map(([id]) => id) } }, select: { id: true, name: true, entryType: true } })
    : [];
  const nameById = new Map(topAccounts.map((a) => [a.id, a]));

  let approvers: { userId: string; name: string; decided: number; medianMinutes: number | null }[] | undefined;
  if (isAdmin) {
    const groups = new Map<string, number[]>();
    for (const r of decided as { actionedBy: string | null; submittedAt: Date; actionedAt: Date | null }[]) {
      if (!r.actionedBy) continue;
      const list = groups.get(r.actionedBy) || [];
      list.push(minutes(r));
      groups.set(r.actionedBy, list);
    }
    const people = groups.size
      ? await prisma.user.findMany({ where: { id: { in: [...groups.keys()] } }, select: { id: true, name: true } })
      : [];
    const nameOf = new Map(people.map((p) => [p.id, p.name]));
    approvers = [...groups.entries()]
      .map(([userId, mins]) => ({ userId, name: nameOf.get(userId) || "Former user", decided: mins.length, medianMinutes: median(mins) }))
      .sort((a, b) => b.decided - a.decided);
  }

  return {
    days: STATS_DAYS,
    mine: {
      approved: mine.filter((r) => r.status === "APPROVED").length,
      denied: mine.filter((r) => r.status === "DENIED").length,
      medianMinutes: median(mine.map(minutes)),
    },
    scope: {
      received: received.length,
      approved,
      denied,
      byType,
      topRequested: topIds
        .filter(([id]) => nameById.has(id))
        .map(([id, count]) => ({ ...nameById.get(id)!, count })),
    },
    ...(approvers ? { approvers } : {}),
  };
}

// ─── Admin numbers ─────────────────────────────────────────────────────────

async function adminStats(now: Date, openAlerts: number) {
  const [pendingUsers, usersEnding, flaggedThisWeek, apiKeysExpiring, qrPending] = await Promise.all([
    // Same as GET /users/pending-count. With OrkaAuth on, sign-ups are decided there (Phase 11f).
    ORKAAUTH_ENABLED ? Promise.resolve(0) : prisma.user.count({ where: { active: false, revoked: false } }),
    ORKAAUTH_ENABLED
      ? Promise.resolve(0)
      : prisma.user.count({ where: { active: true, endDate: { gt: now, lte: new Date(now.getTime() + 14 * DAY) } } }),
    prisma.workspaceActivityEvent.count({ where: { flagged: true, occurredAt: { gte: new Date(now.getTime() - 7 * DAY) } } }),
    prisma.apiKey.count({ where: { revokedAt: null, expiresAt: { gt: now, lte: new Date(now.getTime() + 7 * DAY) } } }),
    prisma.account.count({
      where: { qaStatus: "APPROVED", entryType: "LOGIN", platformType: "GOOGLE_WORKSPACE", isGoogleSSO: false, totpQrBase64: null },
    }),
  ]);
  return { pendingUsers, usersEnding, flaggedThisWeek, openAlerts, apiKeysExpiring, qrPending };
}

// ─── GET /api/home ─────────────────────────────────────────────────────────

export async function buildHome(u: HomeUser) {
  const now = new Date();
  const staff = isStaff(u);
  const isAdmin = u.role === "ADMIN";

  const [accessed, mineReq, counts, openAlerts] = await Promise.all([
    mostAccessed(u, now),
    myRequestsAndGrants(u, now),
    scopeCounts(u, now),
    isAdmin ? unreviewedAlertCount() : Promise.resolve(0),
  ]);
  const [approvals, admin, loop] = await Promise.all([
    staff ? approvalStats(u, now) : Promise.resolve(null),
    isAdmin ? adminStats(now, openAlerts) : Promise.resolve(null),
    evaluateLoop(u, now, counts, openAlerts),
  ]);

  // Coming up: my grants ending in 7 days, and (staff) rotations due in 7 days in scope.
  const in7 = new Date(now.getTime() + 7 * DAY);
  const comingUp: { kind: string; accountId: string; accountName: string; at: Date }[] = mineReq.grants
    .filter((g) => g.expiresAt && g.expiresAt > now && g.expiresAt <= in7)
    .map((g) => ({
      kind: g.firstRevealedAt ? "grant-ends" : "view-by",
      accountId: g.account.id,
      accountName: g.account.name,
      at: g.expiresAt!,
    }));
  const scope = accountScope(u);
  if (scope) {
    const due = await prisma.account.findMany({
      where: { ...scope, entryType: "LOGIN", qaStatus: "APPROVED", nextRotationDue: { gt: now, lte: in7 } },
      orderBy: { nextRotationDue: "asc" },
      take: 10,
      select: { id: true, name: true, nextRotationDue: true },
    });
    comingUp.push(...due.map((a) => ({ kind: "rotation", accountId: a.id, accountName: a.name, at: a.nextRotationDue! })));
  }
  comingUp.sort((a, b) => a.at.getTime() - b.at.getTime());

  // Your next step: the first that applies.
  let nextStep: Record<string, unknown> | null = null;
  const unviewed = mineReq.grants
    .filter((g) => !g.firstRevealedAt && g.expiresAt && g.expiresAt.getTime() - now.getTime() <= DAY)
    .sort((a, b) => a.expiresAt!.getTime() - b.expiresAt!.getTime())[0];
  if (unviewed) {
    nextStep = { kind: "reveal", accountId: unviewed.account.id, accountName: unviewed.account.name, at: unviewed.expiresAt };
  } else if (counts && counts.oldestPending) {
    nextStep = {
      kind: "approve",
      accountName: counts.oldestPending.accountName,
      at: counts.oldestPending.submittedAt,
      count: counts.pendingApprovals,
    };
  } else if (admin && admin.openAlerts > 0) {
    nextStep = { kind: "alerts", count: admin.openAlerts };
  }

  return {
    role: u.role,
    generatedAt: now,
    nextStep,
    mostAccessed: accessed,
    currentRequests: mineReq.current,
    pastRequests: mineReq.past,
    comingUp: comingUp.slice(0, 10),
    scope: counts
      ? {
          collections: counts.collections,
          pendingApprovals: counts.pendingApprovals,
          oldestPendingAt: counts.oldestPending?.submittedAt ?? null,
          rotationsOverdue: counts.rotationsOverdue,
          weakLogins: counts.weakLogins,
        }
      : null,
    approvals,
    admin,
    loop,
  };
}
