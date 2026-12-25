import { Router, type RequestHandler } from "express";
import { loginSchema, signupSchema } from "@krikbuzz/shared";
import type { AuthService } from "../services/auth/auth.service.js";

export function createAuthRouter(
  authService: AuthService,
  requireAuth: RequestHandler
): Router {
  const router = Router();

  router.post("/signup", async (req, res, next) => {
    try {
      const parsed = signupSchema.parse(req.body);
      const result = await authService.signup(parsed);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post("/login", async (req, res, next) => {
    try {
      const parsed = loginSchema.parse(req.body);
      const result = await authService.login(parsed);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get("/me", requireAuth, (req, res) => {
    res.status(200).json({ user: req.user });
  });

  return router;
}
