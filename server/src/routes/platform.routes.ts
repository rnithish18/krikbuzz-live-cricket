import crypto from "node:crypto";
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import type { Prisma, PrismaClient } from "@prisma/client";
import {
  REACTION_CODES,
  computeAchievements,
  computeMatchMoments,
  computeMomentum,
  computeWinProbability,
  reduce,
  simulateWhatIf,
  xpToLevel,
} from "@krikbuzz/shared";
import type { EventBus } from "../realtime/event-bus.js";
import type { WsHub } from "../realtime/ws-hub.js";
import type { LlmClient } from "../services/ai/llm.js";
import { validateGroundedLine } from "../services/ai/grounding.js";
import type { AuthService } from "../services/auth/auth.service.js";
import type { ChatRateLimiter } from "../services/chat/rate-limiter.js";
import type { MatchRepository } from "../services/match/match.repository.js";

const profilePatchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  favouriteTeam: z.string().trim().max(40).nullable().optional(),
  avatarKey: z
    .enum(["striker", "keeper", "pacer", "spinner", "captain", "analyst"])
    .optional(),
  prefs: z
    .object({
      density: z.enum(["compact", "immersive"]).optional(),
      sounds: z.boolean().optional(),
      animations: z.boolean().optional(),
      fontScale: z.enum(["normal", "large"]).optional(),
      reducedMotion: z.boolean().optional(),
      notifyWickets: z.boolean().optional(),
      notifySixes: z.boolean().optional(),
      notifyInnings: z.boolean().optional(),
      notifyPredictions: z.boolean().optional(),
    })
    .optional(),
});

const reactionSchema = z.object({
  code: z.enum(REACTION_CODES),
});

const pollCreateSchema = z.object({
  question: z.string().trim().min(5).max(160),
  options: z.array(z.string().trim().min(1).max(60)).min(2).max(5),
});

const pollVoteSchema = z.object({
  optionIndex: z.number().int().min(0).max(4),
});

const reportSchema = z.object({
  reason: z.string().trim().min(3).max(200),
});

const groupCreateSchema = z.object({
  name: z.string().trim().min(2).max(60),
  matchId: z.string().trim().min(1).default("demo"),
});

const groupJoinSchema = z.object({
  inviteCode: z.string().trim().min(4).max(16),
});

const whatIfSchema = z.object({
  nextOvers: z.number().min(0.5).max(10),
  addedRuns: z.number().int().min(0).max(150),
  addedWickets: z.number().int().min(0).max(10),
});

function getParamId(raw: string | string[] | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function startOfUtcDay(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function generateInviteCode(): string {
  return crypto.randomBytes(3).toString("hex").toUpperCase();
}

export interface PlatformRouterDeps {
  prisma: PrismaClient;
  matches: MatchRepository;
  eventBus: EventBus;
  wsHub: WsHub;
  llm: LlmClient;
  llmTimeoutMs: number;
  reactionLimiter: ChatRateLimiter;
  authService: AuthService;
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
}

export function createPlatformRouter(deps: PlatformRouterDeps): Router {
  const {
    prisma,
    matches,
    eventBus,
    llm,
    llmTimeoutMs,
    reactionLimiter,
    authService,
    requireAuth,
    requireAdmin,
  } = deps;
  const router = Router();

  const tryReadUserId = (authHeader?: string): string | null => {
    if (!authHeader?.startsWith("Bearer ")) return null;
    try {
      const payload = authService.verifyToken(authHeader.slice(7).trim());
      return payload.sub;
    } catch {
      return null;
    }
  };

  async function computeReactionTallies(matchId: string): Promise<Record<string, number>> {
    const since = new Date(Date.now() - 15 * 60_000);
    const rows = await prisma.fanReaction.groupBy({
      by: ["code"],
      where: { matchId, createdAt: { gte: since } },
      _count: { _all: true },
    });
    const counts: Record<string, number> = {};
    for (const c of REACTION_CODES) counts[c] = 0;
    for (const r of rows) {
      if (r.code in counts) counts[r.code] = r._count._all;
    }
    return counts;
  }

  async function computeDailyChallenges(matchId: string, userId: string | null) {
    const today = startOfUtcDay();
    const defs = [
      { id: "daily-pred-3", title: "Make 3 predictions today", xpReward: 40, target: 3 },
      { id: "daily-exact-1", title: "Nail 1 exact over prediction", xpReward: 60, target: 1 },
      { id: "daily-poll-1", title: "Vote in a live fan poll", xpReward: 25, target: 1 },
      { id: "daily-chat-2", title: "Drop 2 clean chat messages", xpReward: 25, target: 2 },
    ] as const;

    if (!userId) {
      return defs.map((d) => ({ ...d, progress: 0, completed: false, claimed: false }));
    }

    const dayKey = today.toISOString().slice(0, 10);
    const [predCount, exactCount, pollCount, chatCount, claimedRows] = await Promise.all([
      prisma.prediction.count({
        where: { matchId, userId, createdAt: { gte: today } },
      }),
      prisma.prediction.count({
        where: { matchId, userId, status: "SCORED", points: 10, scoredAt: { gte: today } },
      }),
      prisma.fanPollVote.count({
        where: { userId, createdAt: { gte: today } },
      }),
      prisma.chatMessage.count({
        where: { matchId, userId, createdAt: { gte: today } },
      }),
      prisma.xpLedger.findMany({
        where: { userId, eventKey: { startsWith: `challenge:${dayKey}:` } },
        select: { eventKey: true },
      }),
    ]);

    const claimed = new Set(claimedRows.map((r) => r.eventKey));
    const map: Record<string, number> = {
      "daily-pred-3": predCount,
      "daily-exact-1": exactCount,
      "daily-poll-1": pollCount,
      "daily-chat-2": chatCount,
    };

    return defs.map((d) => {
      const progress = map[d.id] ?? 0;
      return {
        ...d,
        progress: Math.min(progress, d.target),
        completed: progress >= d.target,
        claimed: claimed.has(`challenge:${dayKey}:${d.id}`),
      };
    });
  }

  // --- Profile & Personalization ---
  router.get("/me/profile", requireAuth, async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const [user, predStats, exactCount, chatCount, pollCount, ledger] = await Promise.all([
        prisma.user.findUnique({
          where: { id: userId },
          select: {
            id: true,
            email: true,
            name: true,
            role: true,
            favouriteTeam: true,
            avatarKey: true,
            xp: true,
            currentStreak: true,
            bestStreak: true,
            prefs: true,
            createdAt: true,
          },
        }),
        prisma.prediction.aggregate({
          where: { userId, status: "SCORED" },
          _count: { _all: true },
          _sum: { points: true },
        }),
        prisma.prediction.count({
          where: { userId, status: "SCORED", points: 10 },
        }),
        prisma.chatMessage.count({ where: { userId } }),
        prisma.fanPollVote.count({ where: { userId } }),
        prisma.xpLedger.findMany({
          where: { userId },
          orderBy: { createdAt: "desc" },
          take: 15,
        }),
      ]);
      if (!user) {
        res.status(404).json({ error: "User not found" });
        return;
      }
      const totalPreds = await prisma.prediction.count({ where: { userId } });
      const scoredCount = predStats._count._all;
      const totalPoints = predStats._sum.points ?? 0;
      const accuracyPct =
        scoredCount > 0 ? Math.round((exactCount / scoredCount) * 100) : 0;

      res.status(200).json({
        profile: {
          ...user,
          role: user.role === "ADMIN" ? "admin" : "fan",
          levelInfo: xpToLevel(user.xp),
          stats: {
            totalPredictions: totalPreds,
            scoredPredictions: scoredCount,
            exactPredictions: exactCount,
            totalPoints,
            accuracyPct,
            chatMessages: chatCount,
            pollVotes: pollCount,
          },
          achievements: computeAchievements({
            predictions: totalPreds,
            exact: exactCount,
            streak: user.bestStreak,
            chat: chatCount,
            polls: pollCount,
            xp: user.xp,
            points: totalPoints,
          }),
          recentXp: ledger,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/me/profile", requireAuth, async (req, res, next) => {
    try {
      const parsed = profilePatchSchema.parse(req.body);
      const userId = req.user!.id;
      const existing = await prisma.user.findUnique({
        where: { id: userId },
        select: { prefs: true },
      });
      const prevPrefs =
        existing?.prefs && typeof existing.prefs === "object"
          ? (existing.prefs as Record<string, unknown>)
          : {};
      const nextPrefs = parsed.prefs ? { ...prevPrefs, ...parsed.prefs } : prevPrefs;

      const updated = await prisma.user.update({
        where: { id: userId },
        data: {
          ...(parsed.name !== undefined ? { name: parsed.name } : {}),
          ...(parsed.favouriteTeam !== undefined
            ? { favouriteTeam: parsed.favouriteTeam }
            : {}),
          ...(parsed.avatarKey !== undefined ? { avatarKey: parsed.avatarKey } : {}),
          ...(parsed.prefs !== undefined
            ? { prefs: nextPrefs as Prisma.InputJsonValue }
            : {}),
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          favouriteTeam: true,
          avatarKey: true,
          xp: true,
          currentStreak: true,
          bestStreak: true,
          prefs: true,
        },
      });
      res.status(200).json({
        user: {
          ...updated,
          role: updated.role === "ADMIN" ? "admin" : "fan",
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // --- Global Leaderboard ---
  router.get("/leaderboard/global", async (_req, res, next) => {
    try {
      const users = await prisma.user.findMany({
        select: {
          id: true,
          name: true,
          avatarKey: true,
          favouriteTeam: true,
          xp: true,
          currentStreak: true,
          bestStreak: true,
          predictions: {
            where: { status: "SCORED" },
            select: { points: true },
          },
        },
      });

      const ranked = users
        .map((u) => {
          const scoredCount = u.predictions.length;
          const totalPoints = u.predictions.reduce((s, p) => s + p.points, 0);
          const exactCount = u.predictions.filter((p) => p.points === 10).length;
          return {
            userId: u.id,
            name: u.name,
            avatarKey: u.avatarKey,
            favouriteTeam: u.favouriteTeam,
            xp: u.xp,
            level: xpToLevel(u.xp).level,
            totalPoints,
            scoredCount,
            exactCount,
            accuracyPct:
              scoredCount > 0 ? Math.round((exactCount / scoredCount) * 100) : 0,
            currentStreak: u.currentStreak,
            bestStreak: u.bestStreak,
          };
        })
        .filter((u) => u.scoredCount > 0 || u.xp > 0)
        .sort((a, b) => {
          if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
          if (b.xp !== a.xp) return b.xp - a.xp;
          return a.name.localeCompare(b.name);
        })
        .slice(0, 50)
        .map((entry, idx) => ({ rank: idx + 1, ...entry }));

      res.status(200).json({ leaderboard: ranked });
    } catch (err) {
      next(err);
    }
  });

  // --- Match History (Real completed cycles only — zero fabricated fixtures!) ---
  router.get("/matches/:id/history", async (req, res, next) => {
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

      const [summaries, cycleRows] = await Promise.all([
        prisma.summary.findMany({
          where: { matchId },
          orderBy: [{ cycle: "desc" }, { innings: "asc" }],
        }),
        prisma.ball.groupBy({
          by: ["cycle"],
          where: { matchId, cycle: { lt: match.currentCycle } },
          _count: { _all: true },
          _max: { createdAt: true },
          orderBy: { cycle: "desc" },
          take: 15,
        }),
      ]);

      const history = await Promise.all(
        cycleRows.map(async (row) => {
          const balls = await matches.getBallsForCycle(matchId, row.cycle);
          const card = reduce(balls, row.cycle);
          const inn1 = card.innings.find((i) => i.innings === 1) ?? null;
          const inn2 = card.innings.find((i) => i.innings === 2) ?? null;
          const allBatters = card.innings.flatMap((i) => i.batters);
          const allBowlers = card.innings.flatMap((i) => i.bowlers);
          const topBatter = [...allBatters].sort((a, b) => b.runs - a.runs)[0] ?? null;
          const topBowler =
            [...allBowlers].sort(
              (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded
            )[0] ?? null;

          let resultText = "Simulated cycle complete";
          if (inn1 && inn2) {
            if (inn2.runs > inn1.runs) {
              resultText = `${match.teamB} won by ${Math.max(1, 10 - inn2.wickets)} wickets`;
            } else if (inn1.runs > inn2.runs) {
              resultText = `${match.teamA} won by ${inn1.runs - inn2.runs} runs`;
            } else {
              resultText = "Match tied";
            }
          }

          return {
            cycle: row.cycle,
            isSimulated: match.isSimulated,
            ballsCount: row._count._all,
            completedAt: row._max.createdAt?.toISOString() ?? null,
            resultText,
            innings: card.innings.map((i) => ({
              innings: i.innings,
              team: i.innings === 1 ? match.teamA : match.teamB,
              runs: i.runs,
              wickets: i.wickets,
              oversDisplay: i.oversDisplay,
              runRate: Number(i.runRate.toFixed(2)),
              fours: i.fours,
              sixes: i.sixes,
              batters: i.batters,
              bowlers: i.bowlers,
            })),
            topBatter,
            topBowler,
            summaries: summaries
              .filter((s) => s.cycle === row.cycle)
              .map((s) => ({
                innings: s.innings,
                source: s.source,
                highlights: s.highlights,
              })),
          };
        })
      );

      res.status(200).json({ matchId, history });
    } catch (err) {
      next(err);
    }
  });

  // --- Match Moments & Analytics (Momentum + Win Probability Estimate) ---
  router.get("/matches/:id/moments", async (req, res, next) => {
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
      const balls = await matches.getBallsForCycle(matchId, match.currentCycle);
      res.status(200).json({
        matchId,
        cycle: match.currentCycle,
        moments: computeMatchMoments(balls),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/matches/:id/analytics", async (req, res, next) => {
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
      const balls = await matches.getBallsForCycle(matchId, match.currentCycle);
      const card = reduce(balls, match.currentCycle);
      const [reactionCounts, predCount] = await Promise.all([
        computeReactionTallies(matchId),
        prisma.prediction.count({ where: { matchId, cycle: match.currentCycle } }),
      ]);
      res.status(200).json({
        matchId,
        cycle: match.currentCycle,
        momentum: computeMomentum(card, match.oversPerInnings),
        winProbability: computeWinProbability(
          card,
          match.oversPerInnings,
          match.battingTeam,
          match.bowlingTeam
        ),
        participation: {
          cyclePredictions: predCount,
          connectedFans: deps.wsHub.getFanCount(matchId),
          recentReactions: Object.values(reactionCounts).reduce((a, b) => a + b, 0),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // --- Reactions (Real-time DB-persisted + rate-limited) ---
  router.get("/matches/:id/reactions", async (req, res, next) => {
    try {
      const matchId = getParamId(req.params.id);
      if (!matchId) {
        res.status(400).json({ error: "Invalid match ID" });
        return;
      }
      const counts = await computeReactionTallies(matchId);
      res.status(200).json({ matchId, counts });
    } catch (err) {
      next(err);
    }
  });

  router.post("/matches/:id/reactions", async (req, res, next) => {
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
      const parsed = reactionSchema.parse(req.body);
      const userId = tryReadUserId(req.headers.authorization);
      const rateKey = `react:${userId ?? req.ip ?? "anon"}`;
      const rl = await reactionLimiter.consume(rateKey);
      if (!rl.allowed) {
        res.status(429).json({
          error: "Reaction rate limit reached; slow down a moment.",
          retryAfterMs: rl.retryAfterMs,
        });
        return;
      }

      await prisma.fanReaction.create({
        data: { matchId, userId, code: parsed.code },
      });
      const counts = await computeReactionTallies(matchId);
      try {
        await eventBus.publish(matchId, {
          type: "reaction",
          matchId,
          code: parsed.code,
          counts,
        });
      } catch (err) {
        console.error("[reactions] broadcast failed:", err);
      }
      res.status(201).json({ code: parsed.code, counts });
    } catch (err) {
      next(err);
    }
  });

  // --- Fan Polls ---
  router.get("/matches/:id/polls", async (req, res, next) => {
    try {
      const matchId = getParamId(req.params.id);
      if (!matchId) {
        res.status(400).json({ error: "Invalid match ID" });
        return;
      }
      const userId = tryReadUserId(req.headers.authorization);
      const polls = await prisma.fanPoll.findMany({
        where: { matchId, isActive: true },
        orderBy: { createdAt: "desc" },
        take: 10,
        include: { votes: { select: { userId: true, optionIndex: true } } },
      });

      res.status(200).json({
        polls: polls.map((p) => {
          const options = Array.isArray(p.options)
            ? (p.options as string[])
            : [];
          const voteCounts = options.map(() => 0);
          let myVote: number | null = null;
          for (const v of p.votes) {
            if (v.optionIndex >= 0 && v.optionIndex < voteCounts.length) {
              voteCounts[v.optionIndex] = (voteCounts[v.optionIndex] ?? 0) + 1;
            }
            if (userId && v.userId === userId) myVote = v.optionIndex;
          }
          return {
            id: p.id,
            matchId: p.matchId,
            question: p.question,
            options,
            voteCounts,
            totalVotes: p.votes.length,
            myVote,
            createdAt: p.createdAt.toISOString(),
          };
        }),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/matches/:id/polls", requireAuth, requireAdmin, async (req, res, next) => {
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
      const parsed = pollCreateSchema.parse(req.body);
      const poll = await prisma.fanPoll.create({
        data: {
          matchId,
          question: parsed.question,
          options: parsed.options as Prisma.InputJsonValue,
          isActive: true,
        },
      });
      res.status(201).json({ poll });
    } catch (err) {
      next(err);
    }
  });

  router.post("/matches/:id/polls/:pollId/vote", requireAuth, async (req, res, next) => {
    try {
      const matchId = getParamId(req.params.id);
      const pollId = getParamId(req.params.pollId);
      if (!matchId || !pollId) {
        res.status(400).json({ error: "Invalid match or poll ID" });
        return;
      }
      const parsed = pollVoteSchema.parse(req.body);
      const poll = await prisma.fanPoll.findFirst({
        where: { id: pollId, matchId, isActive: true },
      });
      if (!poll) {
        res.status(404).json({ error: "Poll not found" });
        return;
      }
      const options = Array.isArray(poll.options) ? (poll.options as string[]) : [];
      if (parsed.optionIndex >= options.length) {
        res.status(400).json({ error: "Invalid option index" });
        return;
      }

      const userId = req.user!.id;
      try {
        await prisma.$transaction(async (tx) => {
          await tx.fanPollVote.create({
            data: { pollId, userId, optionIndex: parsed.optionIndex },
          });
          // Idempotent XP reward for participating in poll
          const xpRes = await tx.xpLedger.createMany({
            data: [
              {
                userId,
                eventKey: `poll:${pollId}`,
                amount: 15,
                reason: "Voted in live fan poll",
              },
            ],
            skipDuplicates: true,
          });
          if (xpRes.count > 0) {
            await tx.user.update({
              where: { id: userId },
              data: { xp: { increment: 15 } },
            });
          }
        });
      } catch (err) {
        if ((err as { code?: string }).code === "P2002") {
          res.status(409).json({ error: "You already voted in this poll" });
          return;
        }
        throw err;
      }

      const votes = await prisma.fanPollVote.findMany({
        where: { pollId },
        select: { optionIndex: true },
      });
      const voteCounts = options.map(() => 0);
      for (const v of votes) {
        if (v.optionIndex >= 0 && v.optionIndex < voteCounts.length) {
          voteCounts[v.optionIndex] = (voteCounts[v.optionIndex] ?? 0) + 1;
        }
      }
      try {
        await eventBus.publish(matchId, {
          type: "poll_update",
          matchId,
          pollId,
          voteCounts,
          totalVotes: votes.length,
        });
      } catch {}

      res.status(200).json({ pollId, voteCounts, totalVotes: votes.length, myVote: parsed.optionIndex });
    } catch (err) {
      next(err);
    }
  });

  // --- Chat Report & Admin Pin ---
  router.post("/matches/:id/chat/:messageId/report", requireAuth, async (req, res, next) => {
    try {
      const matchId = getParamId(req.params.id);
      const messageId = getParamId(req.params.messageId);
      if (!matchId || !messageId) {
        res.status(400).json({ error: "Invalid ID" });
        return;
      }
      const parsed = reportSchema.parse(req.body);
      const msg = await prisma.chatMessage.findFirst({
        where: { id: messageId, matchId },
      });
      if (!msg) {
        res.status(404).json({ error: "Message not found" });
        return;
      }
      const report = await prisma.chatReport.create({
        data: { messageId, reporterId: req.user!.id, reason: parsed.reason },
      });
      res.status(201).json({ report: { id: report.id, status: report.status } });
    } catch (err) {
      next(err);
    }
  });

  router.post("/matches/:id/chat/:messageId/pin", requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const matchId = getParamId(req.params.id);
      const messageId = getParamId(req.params.messageId);
      if (!matchId || !messageId) {
        res.status(400).json({ error: "Invalid ID" });
        return;
      }
      const existing = await prisma.chatMessage.findFirst({
        where: { id: messageId, matchId },
      });
      if (!existing) {
        res.status(404).json({ error: "Message not found" });
        return;
      }
      const updated = await prisma.chatMessage.update({
        where: { id: messageId },
        data: { isPinned: !existing.isPinned },
      });
      try {
        await eventBus.publish(matchId, {
          type: "chat_pin",
          matchId,
          messageId,
          isPinned: updated.isPinned,
        });
      } catch {}
      res.status(200).json({ messageId, isPinned: updated.isPinned });
    } catch (err) {
      next(err);
    }
  });

  // --- Daily Challenges & Server-Validated XP Claim ---
  router.get("/matches/:id/challenges", async (req, res, next) => {
    try {
      const matchId = getParamId(req.params.id);
      if (!matchId) {
        res.status(400).json({ error: "Invalid match ID" });
        return;
      }
      const userId = tryReadUserId(req.headers.authorization);
      const challenges = await computeDailyChallenges(matchId, userId);
      res.status(200).json({ matchId, challenges });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/matches/:id/challenges/:challengeId/claim",
    requireAuth,
    async (req, res, next) => {
      try {
        const matchId = getParamId(req.params.id);
        const challengeId = getParamId(req.params.challengeId);
        if (!matchId || !challengeId) {
          res.status(400).json({ error: "Invalid ID" });
          return;
        }
        const userId = req.user!.id;
        const list = await computeDailyChallenges(matchId, userId);
        const target = list.find((c) => c.id === challengeId);
        if (!target) {
          res.status(404).json({ error: "Challenge not found" });
          return;
        }
        if (!target.completed) {
          res.status(409).json({ error: "Challenge not completed yet" });
          return;
        }
        const dayKey = startOfUtcDay().toISOString().slice(0, 10);
        const eventKey = `challenge:${dayKey}:${challengeId}`;

        const granted = await prisma.$transaction(async (tx) => {
          const ins = await tx.xpLedger.createMany({
            data: [
              {
                userId,
                eventKey,
                amount: target.xpReward,
                reason: `Completed challenge: ${target.title}`,
              },
            ],
            skipDuplicates: true,
          });
          if (ins.count === 0) return false;
          await tx.user.update({
            where: { id: userId },
            data: { xp: { increment: target.xpReward } },
          });
          return true;
        });

        if (!granted) {
          res.status(409).json({ error: "Challenge reward already claimed today" });
          return;
        }
        res.status(200).json({ claimed: true, xpAwarded: target.xpReward });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Friends Battle Private Prediction Groups ---
  router.get("/groups", requireAuth, async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const memberships = await prisma.predictionGroupMember.findMany({
        where: { userId },
        include: {
          group: {
            include: {
              members: {
                include: {
                  user: {
                    select: {
                      id: true,
                      name: true,
                      avatarKey: true,
                      xp: true,
                      predictions: {
                        where: { status: "SCORED" },
                        select: { matchId: true, points: true },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        orderBy: { joinedAt: "desc" },
      });

      const groups = memberships.map((m) => {
        const g = m.group;
        const standings = g.members
          .map((mem) => {
            const preds = mem.user.predictions.filter((p) => p.matchId === g.matchId);
            const totalPoints = preds.reduce((s, p) => s + p.points, 0);
            const exact = preds.filter((p) => p.points === 10).length;
            return {
              userId: mem.user.id,
              name: mem.user.name,
              avatarKey: mem.user.avatarKey,
              xp: mem.user.xp,
              totalPoints,
              exactCount: exact,
              scoredCount: preds.length,
            };
          })
          .sort((a, b) => b.totalPoints - a.totalPoints || b.exactCount - a.exactCount)
          .map((s, idx) => ({ rank: idx + 1, ...s }));

        return {
          id: g.id,
          name: g.name,
          inviteCode: g.inviteCode,
          matchId: g.matchId,
          memberCount: standings.length,
          standings,
        };
      });

      res.status(200).json({ groups });
    } catch (err) {
      next(err);
    }
  });

  router.post("/groups", requireAuth, async (req, res, next) => {
    try {
      const parsed = groupCreateSchema.parse(req.body);
      const match = await matches.getMatch(parsed.matchId);
      if (!match) {
        res.status(404).json({ error: "Match not found" });
        return;
      }
      const userId = req.user!.id;
      const inviteCode = generateInviteCode();
      const group = await prisma.$transaction(async (tx) => {
        const g = await tx.predictionGroup.create({
          data: {
            name: parsed.name,
            matchId: parsed.matchId,
            inviteCode,
            ownerId: userId,
          },
        });
        await tx.predictionGroupMember.create({
          data: { groupId: g.id, userId },
        });
        return g;
      });
      res.status(201).json({ group });
    } catch (err) {
      next(err);
    }
  });

  router.post("/groups/join", requireAuth, async (req, res, next) => {
    try {
      const parsed = groupJoinSchema.parse(req.body);
      const code = parsed.inviteCode.toUpperCase();
      const group = await prisma.predictionGroup.findUnique({
        where: { inviteCode: code },
      });
      if (!group) {
        res.status(404).json({ error: "Invite code not found" });
        return;
      }
      await prisma.predictionGroupMember.upsert({
        where: { groupId_userId: { groupId: group.id, userId: req.user!.id } },
        update: {},
        create: { groupId: group.id, userId: req.user!.id },
      });
      res.status(200).json({ group: { id: group.id, name: group.name, inviteCode: group.inviteCode } });
    } catch (err) {
      next(err);
    }
  });

  // --- CricketIQ What-If Simulator (pure read-only, never modifies DB) ---
  router.post("/matches/:id/what-if", async (req, res, next) => {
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
      const parsed = whatIfSchema.parse(req.body);
      const balls = await matches.getBallsForCycle(matchId, match.currentCycle);
      const card = reduce(balls, match.currentCycle);
      const result = simulateWhatIf(
        card,
        match.oversPerInnings,
        match.battingTeam,
        match.bowlingTeam,
        parsed
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  // --- CricketIQ Match Strategist (grounded facts + LLM interpretation + template fallback) ---
  router.post("/matches/:id/ask/strategy", async (req, res, next) => {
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
      const balls = await matches.getBallsForCycle(matchId, match.currentCycle);
      const card = reduce(balls, match.currentCycle);
      const inn = card.current;
      if (!inn || inn.legalBalls === 0) {
        res.status(200).json({
          source: "template",
          facts: ["Waiting for deliveries in the current cycle."],
          interpretation: "Not enough live delivery data yet for tactical analysis.",
          momentum: computeMomentum(card, match.oversPerInnings),
          winProbability: computeWinProbability(
            card,
            match.oversPerInnings,
            match.battingTeam,
            match.bowlingTeam
          ),
        });
        return;
      }

      const momentum = computeMomentum(card, match.oversPerInnings);
      const winProbability = computeWinProbability(
        card,
        match.oversPerInnings,
        match.battingTeam,
        match.bowlingTeam
      );
      const maxBalls = match.oversPerInnings * 6;
      const ballsLeft = Math.max(0, maxBalls - inn.legalBalls);
      const topBatter = [...inn.batters].sort((a, b) => b.runs - a.runs)[0];
      const topBowler = [...inn.bowlers].sort(
        (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded
      )[0];
      const facts: string[] = [
        `Score: ${match.battingTeam} ${inn.runs}/${inn.wickets} in ${inn.oversDisplay} overs (CRR ${inn.runRate.toFixed(2)}).`,
        `Partnership: ${inn.partnership.runs} runs off ${inn.partnership.balls} balls.`,
      ];
      if (card.target !== null) {
        const need = Math.max(0, card.target - inn.runs);
        const rrr = ballsLeft > 0 ? (need * 6) / ballsLeft : 0;
        facts.push(`Target ${card.target}: need ${need} off ${ballsLeft} balls (RRR ${rrr.toFixed(2)}).`);
      }
      if (topBatter) {
        facts.push(`Top scorer: ${topBatter.name} ${topBatter.runs} (${topBatter.balls}).`);
      }
      if (topBowler) {
        facts.push(`Best bowler: ${topBowler.name} ${topBowler.wickets}-${topBowler.runsConceded} (${topBowler.oversDisplay}).`);
      }

      const fallbackInterpretation =
        momentum.label === "Batting Surge"
          ? `${match.battingTeam} holds momentum (${momentum.recentRuns} off the last ${momentum.recentBalls} balls). Bowling side needs dot-ball pressure and a breakthrough to slow the rate.`
          : momentum.label === "Bowling Pressure"
            ? `${match.bowlingTeam} is building pressure (${momentum.recentWickets} wicket(s) recently). Batting pair should rotate strike before taking calculated risks.`
            : `Match is evenly poised around ${inn.runRate.toFixed(2)} rpo. Protecting wickets into the final overs keeps scoring flexibility open.`;

      const llmRes = await llm({
        system:
          "You are a concise T20 cricket strategist. Write 2 short sentences interpreting the provided match facts tactically. NEVER introduce any number, score, or player name not explicitly present in the facts. No emojis.",
        user: facts.join(" "),
        timeoutMs: llmTimeoutMs,
        maxTokens: 280,
        temperature: 0.2,
      });

      let interpretation = fallbackInterpretation;
      let source: "llm" | "template" = "template";
      let provider: string | null = null;
      if (llmRes) {
        const allowedNums = new Set<number>(
          (facts.join(" ").match(/\d+/g) ?? []).map(Number)
        );
        const allowedNames = new Set<string>(
          [match.teamA, match.teamB, match.battingTeam, match.bowlingTeam, topBatter?.name ?? "", topBowler?.name ?? ""]
            .join(" ")
            .toLowerCase()
            .replace(/[^a-z\s]/g, " ")
            .split(/\s+/)
            .filter(Boolean)
        );
        const check = validateGroundedLine(llmRes.text, {
          allowedNumbers: allowedNums,
          allowedRunNumbers: allowedNums,
          allowedNames,
        });
        if (check.valid) {
          interpretation = llmRes.text;
          source = "llm";
          provider = llmRes.provider;
        }
      }

      res.status(200).json({
        source,
        provider,
        facts,
        interpretation,
        momentum,
        winProbability,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
