/**
 * API key management for the external audit API (Phase 4c §4a).
 * Mounted at /api/api-keys. ADMIN only, cookie session + CSRF (global).
 *
 * Deliberately not in routes/integrations.ts: that file holds
 * unauthenticated, signature-verified webhook paths, and mixing admin
 * endpoints into it invites a missing-guard mistake.
 *
 * The plaintext key appears in exactly two responses (create, regenerate),
 * once each. keyHash never leaves the server.
 */
import { Router, Response, NextFunction } from "express";
import { requireAuth, requireRole, AuthenticatedRequest } from "../middleware/auth";
import { noStore } from "../middleware/apiKey";
import { apiKeyStepUpLimiter } from "../middleware/rateLimit";
import { asString } from "../utils/reqValue";
import { ipBlockGuard } from "../services/authThrottle";
import {
  ApiKeyError,
  KeyActor,
  createKey,
  listKeys,
  parseExpiry,
  parseName,
  regenerateKey,
  revokeKey,
  verifyStepUp,
} from "../services/apiKeys";
import { ORKAAUTH_ENABLED, STEP_UP_MAX_AGE_SECONDS } from "../config/orkaauth";
import { hasFreshTotp } from "../services/orkaauthToken";
import { writeAuditSafe } from "../services/audit";

const router = Router();

/**
 * Step-up before creating or regenerating a key. Flag off: a fresh code
 * from the admin's authenticator (verifyStepUp). OrkaAuth sign-in on
 * (Phase 11b §5, GUIDE §8): the token's TOTP check must be at most 5
 * minutes old, else 403 {error: "step_up"} and the frontend sends the admin
 * through /api/auth/orkaauth/stepup.
 */
async function stepUp(req: AuthenticatedRequest, actor: KeyActor): Promise<void> {
  if (!ORKAAUTH_ENABLED) {
    await verifyStepUp(actor, req.body?.mfaCode, req);
    return;
  }
  if (req.orkaauth && hasFreshTotp(req.orkaauth.claims, STEP_UP_MAX_AGE_SECONDS)) return;
  await writeAuditSafe({
    action: "API_KEY_STEPUP_FAILED",
    userId: actor.id,
    actorEmail: actor.email,
    metadata: { reason: "STEP_UP_REQUIRED" },
    req,
  });
  throw new ApiKeyError(403, "step_up", "STEP_UP_REQUIRED");
}

router.use(noStore);
router.use(requireAuth);
router.use(requireRole("ADMIN"));

const actorOf = (req: AuthenticatedRequest): KeyActor => ({
  id: req.user!.id,
  email: req.user!.email,
  name: req.user!.name,
});

function sendError(res: Response, error: unknown, label: string) {
  if (error instanceof ApiKeyError) {
    res.status(error.status).json({ error: error.message, ...(error.code && { code: error.code }) });
    return;
  }
  console.error(`[API Keys] ${label} failed:`, error);
  res.status(500).json({ error: "Something went wrong managing API keys." });
}

// Body validation runs before the step-up, so a typo in the name doesn't
// burn an authenticator code or a rate-limit slot.
function validateCreate(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    res.locals.name = parseName(req.body?.name);
    res.locals.days = parseExpiry(req.body?.expiresInDays);
    next();
  } catch (error) {
    sendError(res, error, "validate");
  }
}

function validateRegenerate(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const raw = req.body?.expiresInDays;
    res.locals.days = raw === undefined ? undefined : parseExpiry(raw);
    next();
  } catch (error) {
    sendError(res, error, "validate");
  }
}

// GET /api/api-keys[?include=all]
router.get("/", async (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(await listKeys(asString(req.query.include as string | undefined) === "all"));
  } catch (error) {
    sendError(res, error, "list");
  }
});

// POST /api/api-keys  { name, expiresInDays: 30|90|365|null, mfaCode }
router.post("/", validateCreate, ipBlockGuard, apiKeyStepUpLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const actor = actorOf(req);
    await stepUp(req, actor);
    res.status(201).json(await createKey(actor, res.locals.name, res.locals.days, req));
  } catch (error) {
    sendError(res, error, "create");
  }
});

// POST /api/api-keys/:id/regenerate  { mfaCode, expiresInDays? }
router.post(
  "/:id/regenerate",
  validateRegenerate,
  ipBlockGuard,
  apiKeyStepUpLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const actor = actorOf(req);
      await stepUp(req, actor);
      res.status(201).json(await regenerateKey(actor, asString(req.params.id)!, res.locals.days, req));
    } catch (error) {
      sendError(res, error, "regenerate");
    }
  },
);

// DELETE /api/api-keys/:id — revoke. No step-up: incident response must be fast.
router.delete("/:id", async (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(await revokeKey(actorOf(req), asString(req.params.id)!, req));
  } catch (error) {
    sendError(res, error, "revoke");
  }
});

export default router;
