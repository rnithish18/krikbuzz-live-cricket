import type { PrismaClient } from "@prisma/client";
import {
  BALLS_PER_OVER,
  MAX_WICKETS,
  OVER_START,
  bucketForRuns,
  scorePredictionBucket,
  type PredictionBucket,
  type PredictionInput,
} from "@krikbuzz/shared";
import type { EventBus } from "../../realtime/event-bus.js";
import { advisoryLockKey } from "../match/match.repository.js";

export class PredictionError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
    this.name = "PredictionError";
  }
}

export interface PredictionView {
  id: string;
  userId: string;
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  points: number;
  actualRuns: number | null;
  status: "PENDING" | "SCORED";
  createdAt: string;
  scoredAt: string | null;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  totalPoints: number;
  exactCount: number;
  adjacentCount: number;
  scoredCount: number;
  accuracyPct: number;
}

export interface OverScoreResult {
  scoredCount: number;
  actualRuns: number;
  actualBucket: PredictionBucket | null;
}

export interface CrowdCounts {
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  total: number;
  buckets: Record<PredictionBucket, number>;
}

function toView(row: {
  id: string;
  userId: string;
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  bucket: string;
  points: number;
  actualRuns: number | null;
  status: "PENDING" | "SCORED";
  createdAt: Date;
  scoredAt: Date | null;
}): PredictionView {
  return {
    id: row.id,
    userId: row.userId,
    matchId: row.matchId,
    cycle: row.cycle,
    innings: row.innings,
    over: row.over,
    bucket: row.bucket as PredictionBucket,
    points: row.points,
    actualRuns: row.actualRuns,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    scoredAt: row.scoredAt ? row.scoredAt.toISOString() : null,
  };
}

export class PredictionService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly eventBus: EventBus
  ) {}

  async submitPrediction(
    matchId: string,
    userId: string,
    input: PredictionInput
  ): Promise<PredictionView> {
    const lockKey = advisoryLockKey(matchId);

    try {
      const created = await this.prisma.$transaction(
        async (tx) => {
          // Same transaction-scoped advisory lock key as simulator ball insertion:
          // a lock (first ball) and prediction arriving concurrently strictly serialize here.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`;

          const match = await tx.match.findUnique({ where: { id: matchId } });
          if (!match) {
            throw new PredictionError("Match not found", 404);
          }

          if (input.over < OVER_START || input.over > match.oversPerInnings) {
            throw new PredictionError(
              `Over must be between ${OVER_START} and ${match.oversPerInnings}`,
              400
            );
          }

          const latestBall = await tx.ball.findFirst({
            where: { matchId },
            orderBy: { seq: "desc" },
          });

          const currentCycle = latestBall?.cycle ?? match.currentCycle;
          const currentInnings = latestBall?.innings ?? match.currentInnings;
          const currentOver = latestBall?.over ?? OVER_START;

          // Final over of a cycle: accept innings 1, over OVER_START for next cycle.
          const inFinalOverOfCycle =
            latestBall !== null &&
            currentInnings === 2 &&
            currentOver === match.oversPerInnings;

          let targetCycle = currentCycle;
          if (
            inFinalOverOfCycle &&
            input.innings === 1 &&
            input.over === OVER_START
          ) {
            targetCycle = currentCycle + 1;
          } else {
            // Reject predictions for past innings within the same cycle.
            if (input.innings < currentInnings) {
              throw new PredictionError("Over is already locked", 409);
            }
          }

          // Lock rule: over locks as soon as its first delivery is stored in PostgreSQL.
          const firstBall = await tx.ball.findFirst({
            where: {
              matchId,
              cycle: targetCycle,
              innings: input.innings,
              over: input.over,
            },
            select: { id: true },
          });
          if (firstBall) {
            throw new PredictionError(
              "Over is already locked because its first delivery has been stored",
              409
            );
          }

          // Reject predictions for skipped past overs in the same cycle/innings.
          if (
            targetCycle === currentCycle &&
            input.innings === currentInnings &&
            latestBall !== null &&
            input.over < currentOver
          ) {
            throw new PredictionError("Over is already locked", 409);
          }

          const row = await tx.prediction.create({
            data: {
              userId,
              matchId,
              cycle: targetCycle,
              innings: input.innings,
              over: input.over,
              bucket: input.bucket,
              status: "PENDING",
            },
          });

          return toView(row);
        },
        { timeout: 10_000 }
      );

      return created;
    } catch (err) {
      if (err instanceof PredictionError) throw err;
      if (
        typeof err === "object" &&
        err !== null &&
        "code" in err &&
        err.code === "P2002"
      ) {
        throw new PredictionError(
          "You have already submitted a prediction for this over",
          409
        );
      }
      throw err;
    }
  }

  /**
   * Idempotently scores all PENDING predictions for a completed over in one DB transaction.
   * Extras count toward actual over runs.
   */
  async scoreCompletedOver(
    matchId: string,
    cycle: number,
    innings: number,
    over: number
  ): Promise<OverScoreResult> {
    const result = await this.prisma.$transaction(
      async (tx) => {
        const overBalls = await tx.ball.findMany({
          where: { matchId, cycle, innings, over },
          orderBy: { seq: "asc" },
        });
        if (overBalls.length === 0) {
          return { scoredCount: 0, actualRuns: 0, actualBucket: null };
        }

        const legalBalls = overBalls.filter((b) => b.isLegal).length;
        let isComplete = legalBalls >= BALLS_PER_OVER;

        if (!isComplete) {
          // Check if a ball exists in a later over/innings/cycle (over closed early e.g. all out or chase).
          const lastOverSeq = overBalls[overBalls.length - 1]!.seq;
          const laterBall = await tx.ball.findFirst({
            where: { matchId, seq: { gt: lastOverSeq } },
            select: { cycle: true, innings: true, over: true },
          });
          if (
            laterBall &&
            (laterBall.cycle > cycle ||
              laterBall.innings > innings ||
              laterBall.over > over)
          ) {
            isComplete = true;
          }
        }

        if (!isComplete) {
          // Check if innings itself finished on this over (all out or target chased).
          const innBalls = await tx.ball.findMany({
            where: { matchId, cycle, innings },
            select: { batterRuns: true, extraRuns: true, isWicket: true },
          });
          const wickets = innBalls.filter((b) => b.isWicket).length;
          if (wickets >= MAX_WICKETS) {
            isComplete = true;
          } else if (innings === 2) {
            const inn1Agg = await tx.ball.aggregate({
              where: { matchId, cycle, innings: 1 },
              _sum: { batterRuns: true, extraRuns: true },
            });
            const inn1Runs =
              (inn1Agg._sum.batterRuns ?? 0) + (inn1Agg._sum.extraRuns ?? 0);
            const inn2Runs = innBalls.reduce(
              (sum, b) => sum + b.batterRuns + b.extraRuns,
              0
            );
            if (inn2Runs > inn1Runs) isComplete = true;
          }
        }

        if (!isComplete) {
          return { scoredCount: 0, actualRuns: 0, actualBucket: null };
        }

        const actualRuns = overBalls.reduce(
          (sum, b) => sum + b.batterRuns + b.extraRuns,
          0
        );
        const actualBucket = bucketForRuns(actualRuns);

        const pending = await tx.prediction.findMany({
          where: { matchId, cycle, innings, over, status: "PENDING" },
          select: { id: true, bucket: true },
        });
        if (pending.length === 0) {
          return { scoredCount: 0, actualRuns, actualBucket };
        }

        const scoredAt = new Date();
        let scoredCount = 0;
        for (const p of pending) {
          const pts = scorePredictionBucket(
            p.bucket as PredictionBucket,
            actualRuns
          );
          // Conditional updateMany ensures idempotency even under concurrent scorers.
          const upd = await tx.prediction.updateMany({
            where: { id: p.id, status: "PENDING" },
            data: {
              status: "SCORED",
              actualRuns,
              points: pts,
              scoredAt,
            },
          });
          scoredCount += upd.count;
        }

        return { scoredCount, actualRuns, actualBucket };
      },
      { timeout: 10_000 }
    );

    if (result.scoredCount > 0 && result.actualBucket) {
      try {
        await this.eventBus.publish(matchId, {
          type: "prediction_scored",
          matchId,
          cycle,
          innings,
          over,
          actualRuns: result.actualRuns,
          actualBucket: result.actualBucket,
        });
      } catch (err) {
        console.error(
          "[predictions] failed to publish prediction_scored (scores committed):",
          err instanceof Error ? err.message : err
        );
      }
    }

    return result;
  }

  /**
   * Scans PENDING predictions and scores any whose over has already completed
   * (recovers after restart or simulator failover).
   */
  async recoverUnscoredPredictions(matchId: string): Promise<number> {
    const groups = await this.prisma.prediction.findMany({
      where: { matchId, status: "PENDING" },
      distinct: ["cycle", "innings", "over"],
      select: { cycle: true, innings: true, over: true },
    });

    let totalScored = 0;
    for (const g of groups) {
      const res = await this.scoreCompletedOver(
        matchId,
        g.cycle,
        g.innings,
        g.over
      );
      totalScored += res.scoredCount;
    }
    return totalScored;
  }

  async getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
    const match = await this.prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      throw new PredictionError("Match not found", 404);
    }

    const rows = await this.prisma.prediction.findMany({
      where: { matchId, status: "SCORED" },
      include: { user: { select: { id: true, name: true } } },
    });

    const byUser = new Map<
      string,
      {
        userId: string;
        name: string;
        totalPoints: number;
        exactCount: number;
        adjacentCount: number;
        scoredCount: number;
      }
    >();

    for (const row of rows) {
      let entry = byUser.get(row.userId);
      if (!entry) {
        entry = {
          userId: row.userId,
          name: row.user.name,
          totalPoints: 0,
          exactCount: 0,
          adjacentCount: 0,
          scoredCount: 0,
        };
        byUser.set(row.userId, entry);
      }
      entry.totalPoints += row.points;
      entry.scoredCount += 1;
      if (row.points === 10) entry.exactCount += 1;
      else if (row.points === 3) entry.adjacentCount += 1;
    }

    const sorted = [...byUser.values()].sort((a, b) => {
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      if (b.exactCount !== a.exactCount) return b.exactCount - a.exactCount;
      return a.name.localeCompare(b.name);
    });

    return sorted.map((entry, idx) => ({
      rank: idx + 1,
      ...entry,
      accuracyPct:
        entry.scoredCount === 0
          ? 0
          : Math.round((entry.exactCount / entry.scoredCount) * 100),
    }));
  }

  async getUserPredictions(
    matchId: string,
    userId: string
  ): Promise<PredictionView[]> {
    const rows = await this.prisma.prediction.findMany({
      where: { matchId, userId },
      orderBy: [{ cycle: "desc" }, { innings: "desc" }, { over: "desc" }],
      take: 30,
    });
    return rows.map(toView);
  }

  async getCrowdCounts(
    matchId: string,
    cycle: number,
    innings: number,
    over: number
  ): Promise<CrowdCounts> {
    const rows = await this.prisma.prediction.groupBy({
      by: ["bucket"],
      where: { matchId, cycle, innings, over },
      _count: { _all: true },
    });
    const buckets: Record<PredictionBucket, number> = {
      "0-5": 0,
      "6-10": 0,
      "11+": 0,
    };
    let total = 0;
    for (const r of rows) {
      const b = r.bucket as PredictionBucket;
      if (b in buckets) {
        buckets[b] = r._count._all;
        total += r._count._all;
      }
    }
    return { matchId, cycle, innings, over, total, buckets };
  }
}
