import { Router } from "express";
import { z } from "zod";
import type { AuthService } from "../services/auth/auth.service.js";
import type { PushService } from "../services/push/push.service.js";

const subscribeSchema = z.object({
  endpoint: z
    .string()
    .url()
    .max(1024)
    .refine(
      (val) => val.startsWith("https://") || val.startsWith("http://localhost"),
      "Push endpoint must use HTTPS (or localhost for development)."
    ),
  keys: z.object({
    p256dh: z.string().min(10).max(256),
    auth: z.string().min(6).max(128),
  }),
  notifyWickets: z.boolean().optional(),
  notifyInnings: z.boolean().optional(),
  notifyMatch: z.boolean().optional(),
});

const unsubscribeSchema = z.object({
  endpoint: z.string().url().max(1024),
});

export function createPushRouter(
  pushService: PushService,
  authService: AuthService
): Router {
  const router = Router();

  const tryReadUserId = (authHeader?: string): string | null => {
    if (!authHeader?.startsWith("Bearer ")) return null;
    try {
      return authService.verifyToken(authHeader.slice(7).trim()).sub;
    } catch {
      return null;
    }
  };

  router.get("/public-key", (_req, res) => {
    res.status(200).json({
      enabled: pushService.enabled,
      publicKey: pushService.publicKey,
    });
  });

  router.post("/subscribe", async (req, res, next) => {
    try {
      const parsed = subscribeSchema.parse(req.body);
      const userId = tryReadUserId(req.headers.authorization);
      const saved = await pushService.saveSubscription(parsed, userId);
      res.status(201).json({ subscription: saved });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/subscribe", async (req, res, next) => {
    try {
      const parsed = unsubscribeSchema.parse(req.body);
      const removed = await pushService.removeSubscription(parsed.endpoint);
      res.status(200).json({ removed });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
