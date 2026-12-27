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
  status: "PENDING" | "SCORED" | "VOID";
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
  voidedCount: number;
  actualRuns: number;
  actualBucket: PredictionBucket | null;
}

export interface CrowdMeterResult {
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  locked: boolean;
  total: number;
  buckets: Record<PredictionBucket, number> | null;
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
  status: "PENDING" | "SCORED" | "VOID";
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

          // During innings 2 (whether final over or ending early via chase win / all out),
          // predicting innings 1, over OVER_START always targets the next cycle (currentCycle + 1).
          let targetCycle = currentCycle;
          if (
            latestBall !== null &&
            currentInnings === 2 &&
            input.innings === 1 &&
            input.over === OVER_START
          ) {
            targetCycle = currentCycle + 1;
          } else if (input.innings < currentInnings) {
            throw new PredictionError("Over is already locked", 409);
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
   * Idempotently scores or voids all PENDING predictions for an over in one DB transaction.
   * Rules:
   * - Full over (legalBalls >= 6): SCORED (10 exact, 3 adjacent, 0 miss; extras count).
   * - Never-bowled over (0 balls) after innings completed / advanced: VOID (0 pts, excluded from accuracy).
   * - Partly-bowled over (1..5 legal balls) cut short when innings ends early (chase/all out): VOID.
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

        const legalBalls = overBalls.filter((b) => b.isLegal).length;

        // Check whether the innings/cycle has already moved past this innings.
        const laterInningsOrCycleBall = await tx.ball.findFirst({
          where: {
            matchId,
            OR: [
              { cycle: { gt: cycle } },
              { cycle, innings: { gt: innings } },
            ],
          },
          select: { id: true },
        });

        let inningsEnded = laterInningsOrCycleBall !== null;
        if (!inningsEnded) {
          const innBalls = await tx.ball.findMany({
            where: { matchId, cycle, innings },
            select: { batterRuns: true, extraRuns: true, isWicket: true },
          });
          if (innBalls.length > 0) {
            const wickets = innBalls.filter((b) => b.isWicket).length;
            if (wickets >= MAX_WICKETS) {
              inningsEnded = true;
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
              if (inn2Runs > inn1Runs) inningsEnded = true;
            }
          }
        }

        // Case 1: Never-bowled over after innings ended -> VOID.
        if (overBalls.length === 0) {
          if (!inningsEnded) {
            return { scoredCount: 0, voidedCount: 0, actualRuns: 0, actualBucket: null };
          }
          const voided = await tx.prediction.updateMany({
            where: { matchId, cycle, innings, over, status: "PENDING" },
            data: { status: "VOID", points: 0, actualRuns: null, scoredAt: new Date() },
          });
          return {
            scoredCount: 0,
            voidedCount: voided.count,
            actualRuns: 0,
            actualBucket: null,
          };
        }

        // Case 2: Partly-bowled over (1..5 legal balls) ended early -> VOID.
        if (legalBalls < BALLS_PER_OVER) {
          const laterOverBall = await tx.ball.findFirst({
            where: { matchId, cycle, innings, over: { gt: over } },
            select: { id: true },
          });
          if (!inningsEnded && !laterOverBall) {
            // Over is still in progress.
            return { scoredCount: 0, voidedCount: 0, actualRuns: 0, actualBucket: null };
          }
          const actualRuns = overBalls.reduce(
            (sum, b) => sum + b.batterRuns + b.extraRuns,
            0
          );
          const voided = await tx.prediction.updateMany({
            where: { matchId, cycle, innings, over, status: "PENDING" },
            data: { status: "VOID", points: 0, actualRuns, scoredAt: new Date() },
          });
          return {
            scoredCount: 0,
            voidedCount: voided.count,
            actualRuns,
            actualBucket: null,
          };
        }

        // Case 3: Full over (legalBalls >= 6) -> SCORED (extras count).
        const actualRuns = overBalls.reduce(
          (sum, b) => sum + b.batterRuns + b.extraRuns,
          0
        );
        const actualBucket = bucketForRuns(actualRuns);

        const pending = await tx.prediction.findMany({
          where: { matchId, cycle, innings, over, status: "PENDING" },
          select: { id: true, userId: true, bucket: true },
        });
        if (pending.length === 0) {
          return { scoredCount: 0, voidedCount: 0, actualRuns, actualBucket };
        }

        const scoredAt = new Date();
        let scoredCount = 0;
        for (const p of pending) {
          const pts = scorePredictionBucket(
            p.bucket as PredictionBucket,
            actualRuns
          );
          const upd = await tx.prediction.updateMany({
            where: { id: p.id, status: "PENDING" },
            data: {
              status: "SCORED",
              actualRuns,
              points: pts,
              scoredAt,
            },
          });
          if (upd.count > 0) {
            scoredCount += upd.count;
            const xpAmount = pts === 10 ? 25 : pts === 3 ? 10 : 5;
            const xpIns = await tx.xpLedger.createMany({
              data: [
                {
                  userId: p.userId,
                  eventKey: `pred:${p.id}`,
                  amount: xpAmount,
                  reason:
                    pts === 10
                      ? "Exact over prediction"
                      : pts === 3
                        ? "Adjacent over prediction"
                        : "Over prediction participation",
                },
              ],
              skipDuplicates: true,
            });
            if (xpIns.count > 0) {
              const u = await tx.user.findUnique({
                where: { id: p.userId },
                select: { currentStreak: true, bestStreak: true },
              });
              const nextStreak = pts > 0 ? (u?.currentStreak ?? 0) + 1 : 0;
              const nextBest = Math.max(u?.bestStreak ?? 0, nextStreak);
              await tx.user.update({
                where: { id: p.userId },
                data: {
                  xp: { increment: xpAmount },
                  currentStreak: nextStreak,
                  bestStreak: nextBest,
                },
              });
            }
          }
        }

        return { scoredCount, voidedCount: 0, actualRuns, actualBucket };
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
   * Scans PENDING predictions and scores completed overs OR voids never-bowled/partly-bowled overs
   * from completed innings (recovers after restart or failover).
   */
  async recoverUnscoredPredictions(matchId: string): Promise<number> {
    const groups = await this.prisma.prediction.findMany({
      where: { matchId, status: "PENDING" },
      distinct: ["cycle", "innings", "over"],
      select: { cycle: true, innings: true, over: true },
    });

    let totalResolved = 0;
    for (const g of groups) {
      const res = await this.scoreCompletedOver(
        matchId,
        g.cycle,
        g.innings,
        g.over
      );
      totalResolved += res.scoredCount + res.voidedCount;
    }
    return totalResolved;
  }

  async getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
    const match = await this.prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      throw new PredictionError("Match not found", 404);
    }

    // Only SCORED predictions contribute points and accuracy; VOID predictions are excluded.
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

  /**
   * Crowd Meter: reveals bucket split strictly AFTER the over locks
   * (first delivery stored, or match progressed past that over/innings/cycle).
   */
  async getCrowdMeter(
    matchId: string,
    cycle: number,
    innings: number,
    over: number
  ): Promise<CrowdMeterResult> {
    const match = await this.prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      throw new PredictionError("Match not found", 404);
    }

    const lockedBall = await this.prisma.ball.findFirst({
      where: {
        matchId,
        OR: [
          { cycle, innings, over },
          { cycle: { gt: cycle } },
          { cycle, innings: { gt: innings } },
          { cycle, innings, over: { gt: over } },
        ],
      },
      select: { id: true },
    });

    const counts = await this.getCrowdCounts(matchId, cycle, innings, over);
    if (!lockedBall) {
      return {
        matchId,
        cycle,
        innings,
        over,
        locked: false,
        total: counts.total,
        buckets: null,
      };
    }

    return {
      matchId,
      cycle,
      innings,
      over,
      locked: true,
      total: counts.total,
      buckets: counts.buckets,
    };
  }
}
