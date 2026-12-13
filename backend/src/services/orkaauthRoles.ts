/**
 * In-app role changes through OrkaAuth's admin API (Phase 11b §5; port of
 * the reference app's roles.js, GUIDE §4 "Managing roles from inside your
 * app"). Called from the backend only, with the acting admin's own
 * OrkaAuth access token. OrkaAuth decides every change again on its side:
 * no self-grants, no admin roles, no Org- groups from an app token.
 *
 * After OrkaAuth accepts, the target's mirrored row is updated so lists
 * show the change at once; their next request re-mirrors from their token.
 */
import type { Role } from "../lib/prismaClient";
import { prisma } from "../lib/prismaClient";
import { orkaAuthConfig } from "../config/orkaauth";
import type { AuthenticatedRequest } from "../middleware/auth";
import { writeAuditSafe } from "./audit";
import { CLEARANCE_GROUPS, GROUP } from "./orkaauthToken";

const TIMEOUT_MS = 10_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MESSAGES: Record<number, string> = {
  400: "OrkaAuth refused the request as malformed.",
  401: "Your session ended. Sign in again.",
  403: "OrkaAuth refused: you can't change this role. Your own roles and admin roles are managed in the OrkaAuth portal.",
  404: "No such person or role in OrkaAuth.",
  409: "OrkaAuth refused the change.",
  429: "Too many changes. Wait a minute.",
};

const REASONS: Record<string, string> = {
  last_admin: "This would remove OrkaVault's last admin.",
  not_held: "The person doesn't hold that role.",
  state: "The account is disabled in OrkaAuth.",
};

export class OrkaAuthRoleError extends Error {
  constructor(
    public status: number,
    message: string,
    public reason: string | null,
  ) {
    super(message);
  }
}

type Action = "grant" | "revoke";

async function change(req: AuthenticatedRequest, targetId: string, action: Action, group: string): Promise<void> {
  const token = req.orkaauth?.accessToken;
  if (!token) throw new OrkaAuthRoleError(401, MESSAGES[401], null);
  if (!UUID.test(targetId)) throw new OrkaAuthRoleError(400, "Invalid user id.", null);

  let response: globalThis.Response;
  try {
    response = await fetch(`${orkaAuthConfig().adminApiUrl}/users/${targetId}/roles/${action}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ group }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new OrkaAuthRoleError(502, "OrkaAuth is unavailable. Try again.", null);
  }
  if (response.ok) return;

  const reply = (await response.json().catch(() => ({}))) as { reason?: unknown };
  const reason = typeof reply.reason === "string" ? reply.reason : null;
  // Revoking a role the person doesn't hold is already the wanted state.
  if (action === "revoke" && response.status === 409 && reason === "not_held") return;

  await writeAuditSafe({
    action: "ORKAAUTH_ROLE_CHANGE_REFUSED",
    userId: req.user!.id,
    actorEmail: req.user!.email,
    metadata: { targetUserId: targetId, group, action, status: response.status, ...(reason && { reason }) },
    req,
  });
  const message = (reason && REASONS[reason]) ?? MESSAGES[response.status] ?? "OrkaAuth is unavailable. Try again.";
  throw new OrkaAuthRoleError(response.status >= 500 ? 502 : response.status, message, reason);
}

/**
 * USER ↔ MANAGER. Grant first, then revoke, so the person never holds no
 * OrkaVault role in between. Admin roles are portal-only (GUIDE §4).
 */
export async function setRoleViaOrkaAuth(req: AuthenticatedRequest, targetId: string, role: Role): Promise<void> {
  if (role === "MANAGER") {
    await change(req, targetId, "grant", GROUP.MANAGER);
  } else if (role === "USER") {
    await change(req, targetId, "grant", GROUP.USER);
    await change(req, targetId, "revoke", GROUP.MANAGER);
  } else {
    throw new OrkaAuthRoleError(403, "Admin roles are managed in the OrkaAuth portal.", null);
  }
  await mirror(targetId, { role });
}

/**
 * Updates the target's mirrored row and cuts their current access token
 * (tokensValidAfter), so their next request refreshes and gets the new
 * groups instead of re-mirroring the old ones for up to 10 minutes.
 */
async function mirror(
  targetId: string,
  data: { role?: Role; clearanceLevel?: string | null; internationalAccess?: boolean },
): Promise<void> {
  // Rounded DOWN (unlike a forced sign-out): a token refreshed in this same
  // second must still pass, or the target would be signed out instead.
  // Never move an existing, later cutoff (a webhook sign-out) backwards.
  const now = new Date(Math.floor(Date.now() / 1000) * 1000);
  const current = await prisma.user.findUnique({ where: { id: targetId }, select: { tokensValidAfter: true } });
  const cutoff = current?.tokensValidAfter && current.tokensValidAfter > now ? current.tokensValidAfter : now;
  await prisma.user.update({ where: { id: targetId }, data: { ...data, tokensValidAfter: cutoff } });
}

export const CLEARANCE_LEVELS = CLEARANCE_GROUPS.map((c) => c.level);

/** One clearance tier (or none): grant the wanted group, revoke the others. */
export async function setClearanceViaOrkaAuth(
  req: AuthenticatedRequest,
  targetId: string,
  level: string | null,
): Promise<void> {
  const wanted = level === null ? null : CLEARANCE_GROUPS.find((c) => c.level === level);
  if (level !== null && !wanted) throw new OrkaAuthRoleError(400, "Unknown clearance level.", null);
  if (wanted) await change(req, targetId, "grant", wanted.group);
  for (const c of CLEARANCE_GROUPS) {
    if (c !== wanted) await change(req, targetId, "revoke", c.group);
  }
  await mirror(targetId, { clearanceLevel: level });
}

export async function setInternationalViaOrkaAuth(
  req: AuthenticatedRequest,
  targetId: string,
  on: boolean,
): Promise<void> {
  await change(req, targetId, on ? "grant" : "revoke", GROUP.INTERNATIONAL);
  await mirror(targetId, { internationalAccess: on });
}
