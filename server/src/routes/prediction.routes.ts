import { Router, type RequestHandler } from "express";
import { predictionSchema } from "@krikbuzz/shared";
import {
  PredictionError,
  type PredictionService,
} from "../services/predictions/prediction.service.js";

function getParamId(raw: string | string[] | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function createPredictionRouter(
  predictions: PredictionService,
  requireAuth: RequestHandler
): Router {
  const router = Router();

  router.post("/:id/predictions", requireAuth, async (req, res, next) => {
    try {
      const matchId = getParamId(req.params.id);
      if (!matchId) {
        res.status(400).json({ error: "Invalid match ID" });
        return;
      }
      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }

      const parsed = predictionSchema.parse(req.body);
      const prediction = await predictions.submitPrediction(
        matchId,
        req.user.id,
        parsed
      );
      res.status(201).json({ prediction });
    } catch (err) {
      if (err instanceof PredictionError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  router.get("/:id/leaderboard", async (req, res, next) => {
    try {
      const matchId = getParamId(req.params.id);
      if (!matchId) {
        res.status(400).json({ error: "Invalid match ID" });
        return;
      }
      const leaderboard = await predictions.getLeaderboard(matchId);
      res.status(200).json({ matchId, leaderboard });
    } catch (err) {
      if (err instanceof PredictionError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  router.get("/:id/predictions/me", requireAuth, async (req, res, next) => {
    try {
      const matchId = getParamId(req.params.id);
      if (!matchId || !req.user) {
        res.status(400).json({ error: "Invalid request" });
        return;
      }
      const list = await predictions.getUserPredictions(matchId, req.user.id);
      res.status(200).json({ predictions: list });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
