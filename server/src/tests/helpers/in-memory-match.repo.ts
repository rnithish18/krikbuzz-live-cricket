import {
  DEMO_MATCH_ID,
  OVERS_PER_INNINGS,
  type BallRecord,
  type MatchSummary,
} from "@krikbuzz/shared";
import type {
  MatchLockContext,
  MatchRepository,
  NewBallData,
  NextMatchState,
} from "../../services/match/match.repository.js";

export function makeDemoMatch(overrides: Partial<MatchSummary> = {}): MatchSummary {
  return {
    id: DEMO_MATCH_ID,
    name: "Apex Strikers vs Metro Titans (Simulated)",
    tournament: "Krikbuzz T20 Simulated Series",
    teamA: "Apex Strikers",
    teamB: "Metro Titans",
    teamAShort: "APX",
    teamBShort: "MTT",
    oversPerInnings: OVERS_PER_INNINGS,
    isSimulated: true,
    label: "simulated",
    status: "LIVE",
    currentCycle: 1,
    currentInnings: 1,
    battingTeam: "Apex Strikers",
    bowlingTeam: "Metro Titans",
    simulatorEnabled: true,
    ...overrides,
  };
}

export class InMemoryMatchRepository implements MatchRepository {
  private readonly matches = new Map<string, MatchSummary>();
  private readonly ballsByMatch = new Map<string, BallRecord[]>();
  private readonly locks = new Set<string>();
  public beforeGetBallsSinceHook?: (matchId: string, sinceSeq: number) => Promise<void> | void;

  constructor(seedMatches: MatchSummary[] = [makeDemoMatch()]) {
    for (const m of seedMatches) {
      this.matches.set(m.id, { ...m });
      this.ballsByMatch.set(m.id, []);
    }
  }

  async listMatches(): Promise<MatchSummary[]> {
    return [...this.matches.values()].map((m) => ({ ...m }));
  }

  async getMatch(id: string): Promise<MatchSummary | null> {
    const m = this.matches.get(id);
    return m ? { ...m } : null;
  }

  async getBallsSince(matchId: string, sinceSeq: number): Promise<BallRecord[]> {
    if (this.beforeGetBallsSinceHook) {
      await this.beforeGetBallsSinceHook(matchId, sinceSeq);
    }
    const list = this.ballsByMatch.get(matchId) ?? [];
    return list
      .filter((b) => b.seq > sinceSeq)
      .sort((a, b) => a.seq - b.seq)
      .map((b) => ({ ...b }));
  }

  async getBallsSincePage(
    matchId: string,
    afterSeq: number,
    limit: number
  ): Promise<BallRecord[]> {
    if (this.beforeGetBallsSinceHook && afterSeq <= 10) {
      await this.beforeGetBallsSinceHook(matchId, afterSeq);
    }
    const list = this.ballsByMatch.get(matchId) ?? [];
    return list
      .filter((b) => b.seq > afterSeq)
      .sort((a, b) => a.seq - b.seq)
      .slice(0, limit)
      .map((b) => ({ ...b }));
  }

  async getBallsForCycle(matchId: string, cycle: number): Promise<BallRecord[]> {
    const list = this.ballsByMatch.get(matchId) ?? [];
    return list
      .filter((b) => b.cycle === cycle)
      .sort((a, b) => a.seq - b.seq)
      .map((b) => ({ ...b }));
  }

  async getLatestBall(matchId: string): Promise<BallRecord | null> {
    const list = this.ballsByMatch.get(matchId) ?? [];
    if (list.length === 0) return null;
    const sorted = [...list].sort((a, b) => a.seq - b.seq);
    return { ...sorted[sorted.length - 1]! };
  }

  async setSimulatorEnabled(
    matchId: string,
    enabled: boolean
  ): Promise<MatchSummary | null> {
    const m = this.matches.get(matchId);
    if (!m) return null;
    m.simulatorEnabled = enabled;
    return { ...m };
  }

  seedBall(ball: BallRecord): void {
    const list = this.ballsByMatch.get(ball.matchId) ?? [];
    if (list.some((b) => b.seq === ball.seq)) {
      throw new Error(`Duplicate seq ${ball.seq} for match ${ball.matchId}`);
    }
    list.push({ ...ball });
    this.ballsByMatch.set(ball.matchId, list);
  }

  async withMatchLock<T>(
    matchId: string,
    fn: (ctx: MatchLockContext) => Promise<T>
  ): Promise<{ acquired: true; result: T } | { acquired: false }> {
    if (this.locks.has(matchId)) {
      return { acquired: false };
    }
    this.locks.add(matchId);
    try {
      const ctx: MatchLockContext = {
        getLatestBall: () => this.getLatestBall(matchId),
        getMsSinceLatestBall: async () => {
          const latest = await this.getLatestBall(matchId);
          if (!latest) return null;
          return Date.now() - new Date(latest.timestamp).getTime();
        },
        getSnapshot: async () => {
          const match = await this.getMatch(matchId);
          const latestBall = await this.getLatestBall(matchId);
          const msSinceLatestBall = latestBall
            ? Date.now() - new Date(latestBall.timestamp).getTime()
            : null;
          return { match, latestBall, msSinceLatestBall };
        },
        getBallsForCycle: (cycle) => this.getBallsForCycle(matchId, cycle),
        getMatch: () => this.getMatch(matchId),
        saveBallAndUpdateMatch: async (
          ball: NewBallData,
          nextState: NextMatchState
        ) => {
          const m = this.matches.get(matchId);
          if (!m) throw new Error(`Missing match ${matchId}`);
          const record: BallRecord = {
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
            timestamp: new Date().toISOString(),
          };
          this.seedBall(record);
          m.currentCycle = nextState.currentCycle;
          m.currentInnings = nextState.currentInnings;
          m.battingTeam = nextState.battingTeam;
          m.bowlingTeam = nextState.bowlingTeam;
          return record;
        },
      };
      const result = await fn(ctx);
      return { acquired: true, result };
    } finally {
      this.locks.delete(matchId);
    }
  }
}
