import crypto from "node:crypto";
import type {
  DismissalType as DbDismissalType,
  ExtraType as DbExtraType,
  Match as DbMatch,
  Ball as DbBall,
  PrismaClient,
} from "@prisma/client";
import {
  ballTotalRuns,
  isBallLegal,
  type BallRecord,
  type BallWsEvent,
  type DismissalType,
  type ExtraType,
  type MatchSummary,
} from "@krikbuzz/shared";

export interface NewBallData {
  matchId: string;
  seq: number;
  cycle: number;
  innings: number;
  over: number;
  ballNumber: number;
  batter: string;
  nonStriker: string;
  bowler: string;
  batterRuns: number;
  extraType: ExtraType;
  extraRuns: number;
  isLegal: boolean;
  isWicket: boolean;
  dismissalType: DismissalType | null;
  strikerOut: boolean;
}

export interface NextMatchState {
  currentCycle: number;
  currentInnings: number;
  battingTeam: string;
  bowlingTeam: string;
}

export interface MatchLockContext {
  getLatestBall(): Promise<BallRecord | null>;
  /** Returns milliseconds elapsed since latest ball using DB clock (immune to host clock skew). */
  getMsSinceLatestBall(): Promise<number | null>;
  getBallsForCycle(cycle: number): Promise<BallRecord[]>;
  getMatch(): Promise<MatchSummary | null>;
  saveBallAndUpdateMatch(
    ball: NewBallData,
    nextState: NextMatchState
  ): Promise<BallRecord>;
}

export interface MatchRepository {
  listMatches(): Promise<MatchSummary[]>;
  getMatch(id: string): Promise<MatchSummary | null>;
  getBallsSince(matchId: string, sinceSeq: number): Promise<BallRecord[]>;
  getBallsSincePage(
    matchId: string,
    afterSeq: number,
    limit: number
  ): Promise<BallRecord[]>;
  getBallsForCycle(matchId: string, cycle: number): Promise<BallRecord[]>;
  getLatestBall(matchId: string): Promise<BallRecord | null>;
  setSimulatorEnabled(matchId: string, enabled: boolean): Promise<MatchSummary | null>;
  /**
   * Acquires a per-match exclusive lock for the duration of fn.
   * Returns { acquired: false } if another instance already holds the lock.
   */
  withMatchLock<T>(
    matchId: string,
    fn: (ctx: MatchLockContext) => Promise<T>
  ): Promise<{ acquired: true; result: T } | { acquired: false }>;
}

export function toBallWsEvent(ball: BallRecord): BallWsEvent {
  return {
    type: "ball",
    ...ball,
    totalRuns: ballTotalRuns(ball),
    isLegal: isBallLegal(ball.extraType),
  };
}

/**
 * Deterministic signed 64-bit advisory lock key derived from matchId.
 */
export function advisoryLockKey(matchId: string): bigint {
  const hash = crypto.createHash("sha256").update(`krikbuzz:${matchId}`).digest();
  return hash.readBigInt64BE(0);
}

function toMatchSummary(row: DbMatch): MatchSummary {
  return {
    id: row.id,
    name: row.name,
    tournament: row.tournament,
    teamA: row.teamA,
    teamB: row.teamB,
    teamAShort: row.teamAShort,
    teamBShort: row.teamBShort,
    oversPerInnings: row.oversPerInnings,
    isSimulated: row.isSimulated,
    label: row.isSimulated ? "simulated" : "live",
    status: row.status,
    currentCycle: row.currentCycle,
    currentInnings: row.currentInnings,
    battingTeam: row.battingTeam,
    bowlingTeam: row.bowlingTeam,
    simulatorEnabled: row.simulatorEnabled,
  };
}

function toBallRecord(row: DbBall, commentary?: string): BallRecord {
  return {
    matchId: row.matchId,
    seq: row.seq,
    cycle: row.cycle,
    innings: row.innings,
    over: row.over,
    ballNumber: row.ballNumber,
    batter: row.batter,
    nonStriker: row.nonStriker,
    bowler: row.bowler,
    batterRuns: row.batterRuns,
    extraType: row.extraType as ExtraType,
    extraRuns: row.extraRuns,
    isWicket: row.isWicket,
    dismissalType: (row.dismissalType as DismissalType | null) ?? null,
    strikerOut: row.strikerOut,
    ...(commentary !== undefined ? { commentary } : {}),
    timestamp: row.createdAt.toISOString(),
  };
}

export class PrismaMatchRepository implements MatchRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listMatches(): Promise<MatchSummary[]> {
    const rows = await this.prisma.match.findMany({
      orderBy: { createdAt: "asc" },
    });
    return rows.map(toMatchSummary);
  }

  async getMatch(id: string): Promise<MatchSummary | null> {
    const row = await this.prisma.match.findUnique({ where: { id } });
    return row ? toMatchSummary(row) : null;
  }

  async getBallsSince(matchId: string, sinceSeq: number): Promise<BallRecord[]> {
    const rows = await this.prisma.ball.findMany({
      where: { matchId, seq: { gt: sinceSeq } },
      orderBy: { seq: "asc" },
    });
    if (rows.length === 0) return [];

    const seqs = rows.map((r) => r.seq);
    const commentaries = await this.prisma.commentary.findMany({
      where: { matchId, ballSeq: { in: seqs } },
    });
    const commMap = new Map(commentaries.map((c) => [c.ballSeq, c.content]));
    return rows.map((r) => toBallRecord(r, commMap.get(r.seq)));
  }

  async getBallsSincePage(
    matchId: string,
    afterSeq: number,
    limit: number
  ): Promise<BallRecord[]> {
    const rows = await this.prisma.ball.findMany({
      where: { matchId, seq: { gt: afterSeq } },
      orderBy: { seq: "asc" },
      take: limit,
    });
    if (rows.length === 0) return [];

    const seqs = rows.map((r) => r.seq);
    const commentaries = await this.prisma.commentary.findMany({
      where: { matchId, ballSeq: { in: seqs } },
    });
    const commMap = new Map(commentaries.map((c) => [c.ballSeq, c.content]));
    return rows.map((r) => toBallRecord(r, commMap.get(r.seq)));
  }

  async getBallsForCycle(matchId: string, cycle: number): Promise<BallRecord[]> {
    const rows = await this.prisma.ball.findMany({
      where: { matchId, cycle },
      orderBy: { seq: "asc" },
    });
    return rows.map((r) => toBallRecord(r));
  }

  async getLatestBall(matchId: string): Promise<BallRecord | null> {
    const row = await this.prisma.ball.findFirst({
      where: { matchId },
      orderBy: { seq: "desc" },
    });
    return row ? toBallRecord(row) : null;
  }

  async setSimulatorEnabled(
    matchId: string,
    enabled: boolean
  ): Promise<MatchSummary | null> {
    const existing = await this.prisma.match.findUnique({
      where: { id: matchId },
    });
    if (!existing) return null;
    const updated = await this.prisma.match.update({
      where: { id: matchId },
      data: { simulatorEnabled: enabled },
    });
    return toMatchSummary(updated);
  }

  async withMatchLock<T>(
    matchId: string,
    fn: (ctx: MatchLockContext) => Promise<T>
  ): Promise<{ acquired: true; result: T } | { acquired: false }> {
    const key = advisoryLockKey(matchId);

    return this.prisma.$transaction(async (tx) => {
      // Transaction-scoped advisory lock works safely across pooled Postgres connections.
      const lockRows = await tx.$queryRaw<Array<{ locked: boolean }>>`
        SELECT pg_try_advisory_xact_lock(${key}) AS locked
      `;
      if (!lockRows[0]?.locked) {
        return { acquired: false as const };
      }

      const ctx: MatchLockContext = {
        async getLatestBall() {
          const row = await tx.ball.findFirst({
            where: { matchId },
            orderBy: { seq: "desc" },
          });
          return row ? toBallRecord(row) : null;
        },
        async getMsSinceLatestBall() {
          const rows = await tx.$queryRaw<Array<{ age_ms: unknown }>>`
            SELECT (EXTRACT(EPOCH FROM (NOW() - MAX("createdAt"))) * 1000)::double precision AS age_ms
            FROM "balls"
            WHERE "matchId" = ${matchId}
          `;
          const val = rows[0]?.age_ms;
          if (val === null || val === undefined) return null;
          const num = Number(val);
          return Number.isFinite(num) ? num : null;
        },
        async getBallsForCycle(cycle: number) {
          const rows = await tx.ball.findMany({
            where: { matchId, cycle },
            orderBy: { seq: "asc" },
          });
          return rows.map((r) => toBallRecord(r));
        },
        async getMatch() {
          const row = await tx.match.findUnique({ where: { id: matchId } });
          return row ? toMatchSummary(row) : null;
        },
        async saveBallAndUpdateMatch(ball, nextState) {
          const created = await tx.ball.create({
            data: {
              matchId: ball.matchId,
              seq: ball.seq,
              cycle: ball.cycle,
              innings: ball.innings,
              over: ball.over,
              ballNumber: ball.ballNumber,
              batter: ball.batter,
              nonStriker: ball.nonStriker,
              bowler: ball.bowler,
              batterRuns: ball.batterRuns,
              extraType: ball.extraType as DbExtraType,
              extraRuns: ball.extraRuns,
              isLegal: ball.isLegal,
              isWicket: ball.isWicket,
              dismissalType: ball.dismissalType as DbDismissalType | null,
              strikerOut: ball.strikerOut,
            },
          });
          await tx.match.update({
            where: { id: matchId },
            data: {
              currentCycle: nextState.currentCycle,
              currentInnings: nextState.currentInnings,
              battingTeam: nextState.battingTeam,
              bowlingTeam: nextState.bowlingTeam,
            },
          });
          return toBallRecord(created);
        },
      };

      const result = await fn(ctx);
      return { acquired: true as const, result };
    }, { timeout: 15_000 });
  }
}
