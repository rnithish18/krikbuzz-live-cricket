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

export interface MatchLockSnapshot {
  match: MatchSummary | null;
  latestBall: BallRecord | null;
  msSinceLatestBall: number | null;
}

export interface MatchLockContext {
  getLatestBall(): Promise<BallRecord | null>;
  /** Returns milliseconds elapsed since latest ball using DB clock (immune to host clock skew). */
  getMsSinceLatestBall(): Promise<number | null>;
  /** Fetches match, latest ball, and DB-clock age in a single round-trip. */
  getSnapshot(): Promise<MatchLockSnapshot>;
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

function toBallRecord(
  row: DbBall,
  commentary?: string,
  commentarySource?: "TEMPLATE" | "LLM"
): BallRecord {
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
    ...(commentarySource !== undefined ? { commentarySource } : {}),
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
    const commMap = new Map(
      commentaries.map((c) => [c.ballSeq, { content: c.content, source: c.source as "TEMPLATE" | "LLM" }])
    );
    return rows.map((r) => {
      const c = commMap.get(r.seq);
      return toBallRecord(r, c?.content, c?.source);
    });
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
    const commMap = new Map(
      commentaries.map((c) => [c.ballSeq, { content: c.content, source: c.source as "TEMPLATE" | "LLM" }])
    );
    return rows.map((r) => {
      const c = commMap.get(r.seq);
      return toBallRecord(r, c?.content, c?.source);
    });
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
        async getSnapshot() {
          const rows = await tx.$queryRaw<
            Array<{
              m_id: string;
              m_name: string;
              m_tournament: string;
              m_teamA: string;
              m_teamB: string;
              m_teamAShort: string;
              m_teamBShort: string;
              m_oversPerInnings: number;
              m_isSimulated: boolean;
              m_status: "LIVE" | "COMPLETED";
              m_currentCycle: number;
              m_currentInnings: number;
              m_battingTeam: string;
              m_bowlingTeam: string;
              m_simulatorEnabled: boolean;
              b_matchId: string | null;
              b_seq: number | null;
              b_cycle: number | null;
              b_innings: number | null;
              b_over: number | null;
              b_ballNumber: number | null;
              b_batter: string | null;
              b_nonStriker: string | null;
              b_bowler: string | null;
              b_batterRuns: number | null;
              b_extraType: DbExtraType | null;
              b_extraRuns: number | null;
              b_isWicket: boolean | null;
              b_dismissalType: DbDismissalType | null;
              b_strikerOut: boolean | null;
              b_createdAt: Date | null;
              age_ms: unknown;
            }>
          >`
            SELECT
              m."id" AS m_id,
              m."name" AS m_name,
              m."tournament" AS m_tournament,
              m."teamA" AS "m_teamA",
              m."teamB" AS "m_teamB",
              m."teamAShort" AS "m_teamAShort",
              m."teamBShort" AS "m_teamBShort",
              m."oversPerInnings" AS "m_oversPerInnings",
              m."isSimulated" AS "m_isSimulated",
              m."status" AS m_status,
              m."currentCycle" AS "m_currentCycle",
              m."currentInnings" AS "m_currentInnings",
              m."battingTeam" AS "m_battingTeam",
              m."bowlingTeam" AS "m_bowlingTeam",
              m."simulatorEnabled" AS "m_simulatorEnabled",
              b."matchId" AS "b_matchId",
              b."seq" AS b_seq,
              b."cycle" AS b_cycle,
              b."innings" AS b_innings,
              b."over" AS b_over,
              b."ballNumber" AS "b_ballNumber",
              b."batter" AS b_batter,
              b."nonStriker" AS "b_nonStriker",
              b."bowler" AS b_bowler,
              b."batterRuns" AS "b_batterRuns",
              b."extraType" AS "b_extraType",
              b."extraRuns" AS "b_extraRuns",
              b."isWicket" AS "b_isWicket",
              b."dismissalType" AS "b_dismissalType",
              b."strikerOut" AS "b_strikerOut",
              b."createdAt" AS "b_createdAt",
              CASE WHEN b."createdAt" IS NULL THEN NULL
                   ELSE (EXTRACT(EPOCH FROM (NOW() - b."createdAt")) * 1000)::double precision
              END AS age_ms
            FROM "matches" m
            LEFT JOIN LATERAL (
              SELECT * FROM "balls"
              WHERE "matchId" = m."id"
              ORDER BY "seq" DESC
              LIMIT 1
            ) b ON true
            WHERE m."id" = ${matchId}
          `;
          const r = rows[0];
          if (!r) return { match: null, latestBall: null, msSinceLatestBall: null };
          const match: MatchSummary = {
            id: r.m_id,
            name: r.m_name,
            tournament: r.m_tournament,
            teamA: r.m_teamA,
            teamB: r.m_teamB,
            teamAShort: r.m_teamAShort,
            teamBShort: r.m_teamBShort,
            oversPerInnings: r.m_oversPerInnings,
            isSimulated: r.m_isSimulated,
            label: r.m_isSimulated ? "simulated" : "live",
            status: r.m_status,
            currentCycle: r.m_currentCycle,
            currentInnings: r.m_currentInnings,
            battingTeam: r.m_battingTeam,
            bowlingTeam: r.m_bowlingTeam,
            simulatorEnabled: r.m_simulatorEnabled,
          };
          const latestBall: BallRecord | null =
            r.b_seq !== null && r.b_matchId !== null && r.b_createdAt !== null
              ? {
                  matchId: r.b_matchId,
                  seq: r.b_seq,
                  cycle: r.b_cycle!,
                  innings: r.b_innings!,
                  over: r.b_over!,
                  ballNumber: r.b_ballNumber!,
                  batter: r.b_batter!,
                  nonStriker: r.b_nonStriker!,
                  bowler: r.b_bowler!,
                  batterRuns: r.b_batterRuns!,
                  extraType: r.b_extraType as ExtraType,
                  extraRuns: r.b_extraRuns!,
                  isWicket: r.b_isWicket!,
                  dismissalType: (r.b_dismissalType as DismissalType | null) ?? null,
                  strikerOut: r.b_strikerOut ?? true,
                  timestamp: r.b_createdAt.toISOString(),
                }
              : null;
          const numAge =
            r.age_ms === null || r.age_ms === undefined ? NaN : Number(r.age_ms);
          return {
            match,
            latestBall,
            msSinceLatestBall: Number.isFinite(numAge) ? numAge : null,
          };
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
          const id = crypto.randomUUID();
          // Single CTE round-trip: insert ball + update match state atomically.
          const inserted = await tx.$queryRaw<
            Array<{ createdAt: Date }>
          >`
            WITH ins AS (
              INSERT INTO "balls" (
                "id", "matchId", "seq", "cycle", "innings", "over", "ballNumber",
                "batter", "nonStriker", "bowler", "batterRuns", "extraType", "extraRuns",
                "isLegal", "isWicket", "dismissalType", "strikerOut", "createdAt"
              ) VALUES (
                ${id}, ${ball.matchId}, ${ball.seq}, ${ball.cycle}, ${ball.innings},
                ${ball.over}, ${ball.ballNumber}, ${ball.batter}, ${ball.nonStriker},
                ${ball.bowler}, ${ball.batterRuns}, ${ball.extraType}::"ExtraType",
                ${ball.extraRuns}, ${ball.isLegal}, ${ball.isWicket},
                ${ball.dismissalType}::"DismissalType", ${ball.strikerOut}, NOW()
              )
              RETURNING "createdAt"
            ),
            upd AS (
              UPDATE "matches"
              SET
                "currentCycle" = ${nextState.currentCycle},
                "currentInnings" = ${nextState.currentInnings},
                "battingTeam" = ${nextState.battingTeam},
                "bowlingTeam" = ${nextState.bowlingTeam},
                "updatedAt" = NOW()
              WHERE "id" = ${matchId}
            )
            SELECT "createdAt" FROM ins
          `;
          return {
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
            extraType: ball.extraType,
            extraRuns: ball.extraRuns,
            isWicket: ball.isWicket,
            dismissalType: ball.dismissalType,
            strikerOut: ball.strikerOut,
            timestamp: (inserted[0]?.createdAt ?? new Date()).toISOString(),
          };
        },
      };

      const result = await fn(ctx);
      return { acquired: true as const, result };
    }, { timeout: 15_000 });
  }
}
