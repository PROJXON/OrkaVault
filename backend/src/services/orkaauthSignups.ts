/**
 * Self-sign-up approvals through OrkaAuth's service-key API (Phase 11b §7;
 * GUIDE "OrkaVault sign-up approval (`signup:approve`)").
 *
 * OrkaAuth holds the pending sign-ups; OrkaVault decides who may approve
 * them (ADMIN, routes/users.ts) and OrkaAuth records the approver. Approval
 * grants no roles: an admin grants them afterwards.
 *
 * The key (ORKAAUTH_SIGNUP_KEY) is optional until cutover step 8; without
 * it the list answers {configured: false}.
 */
import { orkaAuthConfig } from "../config/orkaauth";

const TIMEOUT_MS = 10_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class SignupError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

export interface PendingSignup {
  id: string;
  email: string;
  displayName: string | null;
  requestedAt: string;
  emailConfirmed: boolean;
  ready: boolean;
}

const REASONS: Record<string, string> = {
  not_ready:
    "This person hasn't finished signing up yet (email confirmed, password, authenticator and terms are all needed).",
  state: "This sign-up was already decided.",
};

const MESSAGES: Record<number, string> = {
  400: "OrkaAuth refused the request.",
  401: "OrkaAuth refused OrkaVault's sign-up key. An admin needs to check the key.",
  404: "No pending sign-up with that id.",
  429: "Too many requests to OrkaAuth. Wait a minute and try again.",
};

export const isSignupKeyConfigured = () => orkaAuthConfig().signupKey !== null;

async function call<T>(method: "GET" | "POST", path: string, body?: Record<string, string>): Promise<T> {
  const config = orkaAuthConfig();
  if (!config.signupKey) throw new SignupError(409, "Sign-up approvals aren't set up yet.", "not_configured");
  let response: globalThis.Response;
  try {
    response = await fetch(`${config.externalApiUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${config.signupKey}`,
        Accept: "application/json",
        ...(body && { "Content-Type": "application/json" }),
      },
      ...(body && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new SignupError(502, "OrkaAuth is unavailable. Try again.", "unavailable");
  }
  const reply = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.ok) return reply as T;
  if (response.status === 401) {
    // The key itself is never logged.
    console.error("[OrkaAuth signups] the service key was refused (401).");
  }
  const reason = typeof reply.reason === "string" ? reply.reason : undefined;
  const message = (reason && REASONS[reason]) ?? MESSAGES[response.status] ?? "OrkaAuth is unavailable. Try again.";
  throw new SignupError(response.status >= 500 ? 502 : response.status, message, reason ?? "failed");
}

export async function listSignups(): Promise<
  { configured: false } | { configured: true; items: PendingSignup[]; serverTime: string | null }
> {
  if (!isSignupKeyConfigured()) return { configured: false };
  const reply = await call<{ items?: unknown; serverTime?: unknown }>("GET", "/v1/signups");
  const items = Array.isArray(reply.items) ? (reply.items as PendingSignup[]) : [];
  return {
    configured: true,
    items: items.map((s) => ({
      id: s.id,
      email: s.email,
      displayName: s.displayName ?? null,
      requestedAt: s.requestedAt,
      emailConfirmed: s.emailConfirmed === true,
      ready: s.ready === true,
    })),
    serverTime: typeof reply.serverTime === "string" ? reply.serverTime : null,
  };
}

function checkId(id: string | undefined): string {
  if (!id || !UUID.test(id)) throw new SignupError(400, "Invalid sign-up id.", "bad_id");
  return id.toLowerCase();
}

/** `approver` = the OrkaVault user's id, which is their OrkaAuth `sub`. */
export async function approveSignup(id: string | undefined, approver: string): Promise<{ id: string; status: string }> {
  return call("POST", `/v1/signups/${checkId(id)}/approve`, { approver });
}

export async function declineSignup(
  id: string | undefined,
  approver: string,
  reason: string | undefined,
): Promise<{ id: string; status: string }> {
  return call("POST", `/v1/signups/${checkId(id)}/decline`, { approver, ...(reason && { reason }) });
}

/** Number of pending sign-ups, for the sidebar badge; 0 without a key. */
export async function countSignups(): Promise<number> {
  const list = await listSignups();
  return list.configured ? list.items.length : 0;
}
