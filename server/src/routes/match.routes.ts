import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { reduce } from "@krikbuzz/shared";
import type { MatchRepository } from "../services/match/match.repository.js";
import type { MatchSimulator } from "../services/simulator/simulator.service.js";

const simulateBodySchema = z
  .object({
    action: z.enum(["step", "start", "stop"]).default("step"),
  })
  .optional();

function getParamId(raw: string | string[] | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function createMatchRouter(
  matchRepo: MatchRepository,
  simulator: MatchSimulator,
  requireAuth: RequestHandler,
  requireAdmin: RequestHandler
): Router {
  const router = Router();

  router.get("/", async (_req, res, next) => {
    try {
      const matches = await matchRepo.listMatches();
      const enriched = await Promise.all(
        matches.map(async (match) => {
          const balls = await matchRepo.getBallsForCycle(
            match.id,
            match.currentCycle
          );
          return {
            ...match,
            cycleStartSeq: balls[0]?.seq ?? null,
            scorecard: reduce(balls, match.currentCycle),
          };
        })
      );
      res.status(200).json({ matches: enriched });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id/balls", async (req, res, next) => {
    try {
      const matchId = getParamId(req.params.id);
      if (!matchId) {
        res.status(400).json({ error: "Invalid match ID" });
        return;
      }
      const match = await matchRepo.getMatch(matchId);
      if (!match) {
        res.status(404).json({ error: "Match not found" });
        return;
      }

      const rawSince = req.query.since;
      let since = 0;
      if (rawSince !== undefined) {
        const parsed = Number(rawSince);
        if (!Number.isInteger(parsed) || parsed < 0) {
          res.status(400).json({ error: "Query parameter 'since' must be a non-negative integer" });
          return;
        }
        since = parsed;
      }

      const balls = await matchRepo.getBallsSince(matchId, since);
      res.status(200).json({ balls });
    } catch (err) {
      next(err);
    }
  });

  router.post("/:id/simulate", requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const matchId = getParamId(req.params.id);
      if (!matchId) {
        res.status(400).json({ error: "Invalid match ID" });
        return;
      }
      const match = await matchRepo.getMatch(matchId);
      if (!match) {
        res.status(404).json({ error: "Match not found" });
        return;
      }

      const body = simulateBodySchema.parse(req.body);
      const action = body?.action ?? "step";

      if (action === "start") {
        await matchRepo.setSimulatorEnabled(matchId, true);
        simulator.start();
        res.status(200).json({ status: "running", matchId });
        return;
      }

      if (action === "stop") {
        await matchRepo.setSimulatorEnabled(matchId, false);
        simulator.stop();
        res.status(200).json({ status: "stopped", matchId });
        return;
      }

      const event = await simulator.tick({ force: true });
      if (!event) {
        res.status(409).json({ error: "Simulator lock busy; try again" });
        return;
      }
      res.status(200).json({ status: "ok", ball: event });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
