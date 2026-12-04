/**
 * Home routes (Phase 9). Logic and scope rules are in services/home.ts.
 * Both use the caller's REAL role; a frontend role preview changes nothing.
 */
import { Router, Response } from "express";
import { requireAuth, AuthenticatedRequest } from "../middleware/auth";
import { buildHome, evaluateLoop } from "../services/home";

const router = Router();

// Per-user numbers: never cache them in a shared cache.
router.use((_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});

// GET /api/home — everything the Home page shows [ALL]; sections depend on role
router.get("/", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(await buildHome(req.user!));
  } catch (error) {
    console.error("[Home]", error);
    res.status(500).json({ error: "Failed to load Home." });
  }
});

// GET /api/home/loop — the weekly loop only, for the sidebar ring [ALL; null for USER]
router.get("/loop", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json({ loop: await evaluateLoop(req.user!) });
  } catch (error) {
    console.error("[Home loop]", error);
    res.status(500).json({ error: "Failed to load your progress." });
  }
});

export default router;
