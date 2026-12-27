import { Router, type RequestHandler } from "express";
import { z } from "zod";
import type { PrismaClient } from "@prisma/client";
import { DEMO_MATCH_ID } from "@krikbuzz/shared";
import type { WsHub } from "../realtime/ws-hub.js";
import type { LlmClient } from "../services/ai/llm.js";
import type { MatchRepository } from "../services/match/match.repository.js";

const reportActionSchema = z.object({
  action: z.enum(["dismiss", "resolve", "delete_message"]),
});

function getParamId(raw: string | string[] | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export interface AdminRouterDeps {
  prisma: PrismaClient;
  matches: MatchRepository;
  wsHub: WsHub;
  llm: LlmClient;
  vapidConfigured: boolean;
  busMode?: string;
  simulatorEnabled?: boolean;
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
}

export function createAdminRouter(deps: AdminRouterDeps): Router {
  const {
    prisma,
    matches,
    wsHub,
    llm,
    vapidConfigured,
    busMode,
    simulatorEnabled,
    requireAuth,
    requireAdmin,
  } = deps;
  const router = Router();

  // Protect EVERY administrative route server-side from database role.
  router.use(requireAuth, requireAdmin);

  router.get("/ai/status", (_req, res) => {
    res.status(200).json(llm.getStatus());
  });

  router.get("/overview", async (_req, res, next) => {
    try {
      const [
        matchList,
        totalUsers,
        totalBalls,
        totalPredictions,
        scoredPredictions,
        totalChat,
        openReports,
        pushSubscriptions,
      ] = await Promise.all([
        matches.listMatches(),
        prisma.user.count(),
        prisma.ball.count(),
        prisma.prediction.count(),
        prisma.prediction.count({ where: { status: "SCORED" } }),
        prisma.chatMessage.count(),
        prisma.chatReport.count({ where: { status: "OPEN" } }),
        prisma.pushSubscription.count(),
      ]);

      const demo = matchList.find((m) => m.id === DEMO_MATCH_ID) ?? matchList[0] ?? null;

      res.status(200).json({
        system: {
          status: "ok",
          uptimeSec: Math.round(process.uptime()),
          connectedFansDemo: demo ? wsHub.getFanCount(demo.id) : 0,
          vapidPushConfigured: vapidConfigured,
          busMode: busMode ?? "unknown",
          simulatorEnabled: simulatorEnabled ?? true,
        },
        counts: {
          users: totalUsers,
          balls: totalBalls,
          predictions: totalPredictions,
          scoredPredictions,
          chatMessages: totalChat,
          openReports,
          pushSubscriptions,
        },
        matches: matchList,
        ai: llm.getStatus(),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/reports", async (_req, res, next) => {
    try {
      const reports = await prisma.chatReport.findMany({
        orderBy: { createdAt: "desc" },
        take: 50,
        include: {
          reporter: { select: { id: true, name: true } },
          message: {
            select: {
              id: true,
              text: true,
              matchId: true,
              createdAt: true,
              user: { select: { id: true, name: true } },
            },
          },
        },
      });
      res.status(200).json({ reports });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/reports/:reportId", async (req, res, next) => {
    try {
      const reportId = getParamId(req.params.reportId);
      if (!reportId) {
        res.status(400).json({ error: "Invalid report ID" });
        return;
      }
      const parsed = reportActionSchema.parse(req.body);
      const report = await prisma.chatReport.findUnique({ where: { id: reportId } });
      if (!report) {
        res.status(404).json({ error: "Report not found" });
        return;
      }

      if (parsed.action === "delete_message") {
        await prisma.chatMessage.deleteMany({ where: { id: report.messageId } });
        res.status(200).json({ status: "deleted" });
        return;
      }

      const nextStatus = parsed.action === "resolve" ? "RESOLVED" : "DISMISSED";
      const updated = await prisma.chatReport.update({
        where: { id: reportId },
        data: { status: nextStatus },
      });
      res.status(200).json({ report: updated });
    } catch (err) {
      next(err);
    }
  });

  router.get("/users", async (_req, res, next) => {
    try {
      const users = await prisma.user.findMany({
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          xp: true,
          favouriteTeam: true,
          createdAt: true,
          _count: { select: { predictions: true, chatMessages: true } },
        },
      });
      res.status(200).json({
        users: users.map((u) => ({
          ...u,
          role: u.role === "ADMIN" ? "admin" : "fan",
          createdAt: u.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
