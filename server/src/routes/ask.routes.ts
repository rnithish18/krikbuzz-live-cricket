import { Router } from "express";
import { askSchema } from "@krikbuzz/shared";
import type { AskService } from "../services/ai/ask.service.js";
import type { SummaryService } from "../services/ai/summary.service.js";
import type { MatchRepository } from "../services/match/match.repository.js";

function getParamId(raw: string | string[] | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function createAskRouter(
  matches: MatchRepository,
  askService: AskService,
  summaries?: SummaryService
): Router {
  const router = Router();

  // Public endpoint (no Bearer token required).
  router.post("/:id/ask", async (req, res, next) => {
    try {
      const matchId = getParamId(req.params.id);
      if (!matchId) {
        res.status(400).json({ error: "Invalid match ID" });
        return;
      }

      const parsed = askSchema.parse(req.body);
      const clientIp = req.ip || req.socket.remoteAddress || "unknown";
      const result = await askService.ask(matchId, parsed.question, clientIp);
      if (!result) {
        res.status(404).json({ error: "Match not found" });
        return;
      }

      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  if (summaries) {
    router.get("/:id/summaries", async (req, res, next) => {
      try {
        const matchId = getParamId(req.params.id);
        if (!matchId) {
          res.status(400).json({ error: "Invalid match ID" });
          return;
        }
        const match = await matches.getMatch(matchId);
        if (!match) {
          res.status(404).json({ error: "Match not found" });
          return;
        }
        const list = await summaries.listSummaries(matchId);
        res.status(200).json({ summaries: list });
      } catch (err) {
        next(err);
      }
    });
  }

  return router;
}
