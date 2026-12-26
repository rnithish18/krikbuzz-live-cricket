import {
  BALLS_PER_OVER,
  DEMO_MATCH_ID,
  MAX_WICKETS,
  OVER_START,
  ballTotalRuns,
  isBallLegal,
  reduce,
  type BallRecord,
  type BallWsEvent,
  type DismissalType,
  type ExtraType,
  type MatchSummary,
} from "@krikbuzz/shared";
import type { EventBus } from "../../realtime/event-bus.js";
import {
  toBallWsEvent,
  type MatchRepository,
  type NewBallData,
} from "../match/match.repository.js";

export const TEAM_A_PLAYERS = [
  "A. Rao",
  "K. Verma",
  "D. Nair",
  "S. Kulkarni",
  "R. Menon",
  "V. Joshi",
  "P. Deshmukh",
  "T. Subramanian",
  "N. Chawla",
  "M. Rathore",
  "H. Bhandari",
] as const;

export const TEAM_B_PLAYERS = [
  "R. Iyer",
  "A. Sharma",
  "J. Gill",
  "K. Pillai",
  "S. Reddy",
  "M. Chatterjee",
  "V. Malhotra",
  "N. Krishnan",
  "D. Patel",
  "G. Bhatia",
  "P. Das",
] as const;

export const ALL_SIM_PLAYERS: readonly string[] = [
  ...TEAM_A_PLAYERS,
  ...TEAM_B_PLAYERS,
];

const DISMISSAL_OPTIONS: readonly DismissalType[] = [
  "CAUGHT",
  "BOWLED",
  "LBW",
  "CAUGHT",
  "STUMPED",
  "HIT_WICKET",
  "RUN_OUT",
];

export interface BallOutcome {
  batterRuns: number;
  extraType: ExtraType;
  extraRuns: number;
  isWicket: boolean;
  dismissalType: DismissalType | null;
  strikerOut: boolean;
}

export interface SimulatorHookContext {
  ball: BallRecord;
  event: BallWsEvent;
  overCompleted: boolean;
  inningsCompleted: boolean;
  cycleCompleted: boolean;
  completedCycleBalls: BallRecord[];
}

export interface SimulatorOptions {
  matchId?: string;
  intervalMs?: number;
  random?: () => number;
  onBallPersisted?: (ctx: SimulatorHookContext) => Promise<void> | void;
}

function getLineups(
  match: MatchSummary,
  innings: number
): { batting: readonly string[]; bowling: readonly string[]; battingTeam: string; bowlingTeam: string } {
  if (innings === 1) {
    return {
      batting: TEAM_A_PLAYERS,
      bowling: TEAM_B_PLAYERS,
      battingTeam: match.teamA,
      bowlingTeam: match.teamB,
    };
  }
  return {
    batting: TEAM_B_PLAYERS,
    bowling: TEAM_A_PLAYERS,
    battingTeam: match.teamB,
    bowlingTeam: match.teamA,
  };
}

function pickBowler(bowling: readonly string[], over: number): string {
  // Rotate bowlers from tail/all-rounders across overs.
  const pool = bowling.slice(5);
  const idx = (over - OVER_START) % pool.length;
  return pool[idx] ?? bowling[bowling.length - 1]!;
}

export function sampleDelivery(random: () => number = Math.random): BallOutcome {
  const r = random();

  if (r < 0.28) {
    return { batterRuns: 0, extraType: "NONE", extraRuns: 0, isWicket: false, dismissalType: null, strikerOut: true };
  }
  if (r < 0.60) {
    return { batterRuns: 1, extraType: "NONE", extraRuns: 0, isWicket: false, dismissalType: null, strikerOut: true };
  }
  if (r < 0.70) {
    return { batterRuns: 2, extraType: "NONE", extraRuns: 0, isWicket: false, dismissalType: null, strikerOut: true };
  }
  if (r < 0.72) {
    return { batterRuns: 3, extraType: "NONE", extraRuns: 0, isWicket: false, dismissalType: null, strikerOut: true };
  }
  if (r < 0.83) {
    return { batterRuns: 4, extraType: "NONE", extraRuns: 0, isWicket: false, dismissalType: null, strikerOut: true };
  }
  if (r < 0.89) {
    return { batterRuns: 6, extraType: "NONE", extraRuns: 0, isWicket: false, dismissalType: null, strikerOut: true };
  }
  if (r < 0.92) {
    return { batterRuns: 0, extraType: "WIDE", extraRuns: 1, isWicket: false, dismissalType: null, strikerOut: true };
  }
  if (r < 0.935) {
    const offBat = random() < 0.5 ? 0 : 1;
    return { batterRuns: offBat, extraType: "NO_BALL", extraRuns: 1, isWicket: false, dismissalType: null, strikerOut: true };
  }
  if (r < 0.945) {
    return { batterRuns: 0, extraType: "BYE", extraRuns: 1, isWicket: false, dismissalType: null, strikerOut: true };
  }
  if (r < 0.955) {
    return { batterRuns: 0, extraType: "LEG_BYE", extraRuns: 1, isWicket: false, dismissalType: null, strikerOut: true };
  }

  const dIdx = Math.floor(random() * DISMISSAL_OPTIONS.length);
  const dismissalType = DISMISSAL_OPTIONS[dIdx] ?? "BOWLED";
  const strikerOut = dismissalType === "RUN_OUT" ? random() < 0.7 : true;
  return {
    batterRuns: dismissalType === "RUN_OUT" && random() < 0.4 ? 1 : 0,
    extraType: "NONE",
    extraRuns: 0,
    isWicket: true,
    dismissalType,
    strikerOut,
  };
}

interface CreaseState {
  cycle: number;
  innings: number;
  over: number;
  ballsInOver: number;
  batter: string;
  nonStriker: string;
  bowler: string;
  battingTeam: string;
  bowlingTeam: string;
}

function deriveNextCrease(
  match: MatchSummary,
  latestBall: BallRecord | null,
  cycleBalls: readonly BallRecord[]
): CreaseState {
  if (!latestBall || cycleBalls.length === 0) {
    const lineups = getLineups(match, 1);
    return {
      cycle: match.currentCycle,
      innings: 1,
      over: OVER_START,
      ballsInOver: 0,
      batter: lineups.batting[0]!,
      nonStriker: lineups.batting[1]!,
      bowler: pickBowler(lineups.bowling, OVER_START),
      battingTeam: lineups.battingTeam,
      bowlingTeam: lineups.bowlingTeam,
    };
  }

  const scorecard = reduce(cycleBalls, latestBall.cycle);
  const inn = scorecard.current;
  if (!inn) {
    const lineups = getLineups(match, 1);
    return {
      cycle: latestBall.cycle,
      innings: 1,
      over: OVER_START,
      ballsInOver: 0,
      batter: lineups.batting[0]!,
      nonStriker: lineups.batting[1]!,
      bowler: pickBowler(lineups.bowling, OVER_START),
      battingTeam: lineups.battingTeam,
      bowlingTeam: lineups.bowlingTeam,
    };
  }

  const maxLegalBalls = match.oversPerInnings * BALLS_PER_OVER;
  const chased =
    inn.innings === 2 && scorecard.target !== null && inn.runs >= scorecard.target;
  const innDone =
    inn.wickets >= MAX_WICKETS || inn.legalBalls >= maxLegalBalls || chased;

  if (innDone) {
    if (inn.innings === 1) {
      const lineups = getLineups(match, 2);
      return {
        cycle: latestBall.cycle,
        innings: 2,
        over: OVER_START,
        ballsInOver: 0,
        batter: lineups.batting[0]!,
        nonStriker: lineups.batting[1]!,
        bowler: pickBowler(lineups.bowling, OVER_START),
        battingTeam: lineups.battingTeam,
        bowlingTeam: lineups.bowlingTeam,
      };
    }

    // Wrap immediately to next cycle with zero stall; seq never resets.
    const nextCycle = latestBall.cycle + 1;
    const lineups = getLineups(match, 1);
    return {
      cycle: nextCycle,
      innings: 1,
      over: OVER_START,
      ballsInOver: 0,
      batter: lineups.batting[0]!,
      nonStriker: lineups.batting[1]!,
      bowler: pickBowler(lineups.bowling, OVER_START),
      battingTeam: lineups.battingTeam,
      bowlingTeam: lineups.bowlingTeam,
    };
  }

  const lineups = getLineups(match, inn.innings);
  let batter = latestBall.batter;
  let nonStriker = latestBall.nonStriker;

  // Replace dismissed batter with next unused player in batting order.
  if (latestBall.isWicket) {
    const used = new Set(inn.batters.map((b) => b.name));
    const nextPlayer =
      lineups.batting.find((p) => !used.has(p)) ?? lineups.batting[lineups.batting.length - 1]!;
    if (latestBall.strikerOut === false) {
      nonStriker = nextPlayer;
    } else {
      batter = nextPlayer;
    }
  }

  // Rotate strike on odd running runs (excludes penalty 1 on wide/no-ball unless ran).
  const runningRuns =
    latestBall.extraType === "WIDE"
      ? latestBall.extraRuns - 1
      : latestBall.extraType === "NO_BALL"
        ? latestBall.batterRuns
        : ballTotalRuns(latestBall);
  if (runningRuns % 2 === 1) {
    [batter, nonStriker] = [nonStriker, batter];
  }

  const ballsInOver = inn.ballsInOver;
  const over = OVER_START + inn.completedOvers;
  const overJustEnded =
    ballsInOver === 0 && inn.legalBalls > 0 && isBallLegal(latestBall.extraType);

  if (overJustEnded) {
    [batter, nonStriker] = [nonStriker, batter];
  }

  return {
    cycle: latestBall.cycle,
    innings: inn.innings,
    over,
    ballsInOver,
    batter,
    nonStriker,
    bowler: pickBowler(lineups.bowling, over),
    battingTeam: lineups.battingTeam,
    bowlingTeam: lineups.bowlingTeam,
  };
}

export class MatchSimulator {
  private readonly matchId: string;
  private readonly intervalMs: number;
  private readonly random: () => number;
  private readonly onBallPersisted?: (ctx: SimulatorHookContext) => Promise<void> | void;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private inFlight = false;
  // Failover-safe cache: only reused when DB latestBall.seq matches cached.lastSeq.
  private cycleCache: { cycle: number; lastSeq: number; balls: BallRecord[] } | null = null;

  constructor(
    private readonly matchRepo: MatchRepository,
    private readonly eventBus: EventBus,
    options: SimulatorOptions = {}
  ) {
    this.matchId = options.matchId ?? DEMO_MATCH_ID;
    this.intervalMs = options.intervalMs ?? 2000;
    this.random = options.random ?? Math.random;
    this.onBallPersisted = options.onBallPersisted;
  }

  get isRunning(): boolean {
    return this.running;
  }

  private scheduleNext(delayMs: number): void {
    if (!this.running) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.loopStep();
    }, Math.max(50, Math.round(delayMs)));
    this.timer.unref?.();
  }

  private async loopStep(): Promise<void> {
    if (!this.running) return;
    try {
      const outcome = await this.tickWithDelay({ force: false });
      this.scheduleNext(outcome.nextDelayMs);
    } catch (err) {
      console.error("[simulator] tick error:", err);
      this.scheduleNext(Math.min(500, this.intervalMs / 2));
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.scheduleNext(50);
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  async tick(options: { force?: boolean } = {}): Promise<BallWsEvent | null> {
    const res = await this.tickWithDelay(options);
    return res.event;
  }

  private async tickWithDelay(
    options: { force?: boolean } = {}
  ): Promise<{ event: BallWsEvent | null; nextDelayMs: number }> {
    if (this.inFlight && !options.force) {
      return { event: null, nextDelayMs: 200 };
    }
    this.inFlight = true;
    try {
      const minGapMs = this.intervalMs * 0.9;
      let retryAfterMs = this.intervalMs;

      const locked = await this.matchRepo.withMatchLock(this.matchId, async (ctx) => {
        // Single round-trip fetches match, latestBall, and DB-clock age.
        const snap = await ctx.getSnapshot();
        const match = snap.match;
        if (!match) return null;
        if (!options.force && !match.simulatorEnabled) {
          retryAfterMs = this.intervalMs;
          return null;
        }

        // Multi-instance freshness guard using DB clock: skip if another instance emitted recently.
        if (!options.force) {
          const ageMs = snap.msSinceLatestBall;
          if (ageMs !== null && ageMs < minGapMs) {
            // Wake right after interval expires so failover happens within ~intervalMs (< 3 s).
            retryAfterMs = Math.max(80, this.intervalMs - ageMs + 60);
            return null;
          }
        }

        const latestBall = snap.latestBall;
        let cycleBalls: BallRecord[];
        if (!latestBall) {
          cycleBalls = [];
          this.cycleCache = null;
        } else if (
          this.cycleCache &&
          this.cycleCache.cycle === latestBall.cycle &&
          this.cycleCache.lastSeq === latestBall.seq
        ) {
          cycleBalls = this.cycleCache.balls;
        } else {
          // Cold start or another instance emitted the previous ball (failover): re-read from DB.
          cycleBalls = await ctx.getBallsForCycle(latestBall.cycle);
          this.cycleCache = {
            cycle: latestBall.cycle,
            lastSeq: latestBall.seq,
            balls: cycleBalls,
          };
        }

        const crease = deriveNextCrease(match, latestBall, cycleBalls);
        const outcome = sampleDelivery(this.random);
        const isLegal = isBallLegal(outcome.extraType);
        const nextLegalInOver = crease.ballsInOver + (isLegal ? 1 : 0);
        const ballNumber = isLegal ? nextLegalInOver : crease.ballsInOver + 1;
        const seq = (latestBall?.seq ?? 0) + 1;

        const newBall: NewBallData = {
          matchId: this.matchId,
          seq,
          cycle: crease.cycle,
          innings: crease.innings,
          over: crease.over,
          ballNumber,
          batter: crease.batter,
          nonStriker: crease.nonStriker,
          bowler: crease.bowler,
          batterRuns: outcome.batterRuns,
          extraType: outcome.extraType,
          extraRuns: outcome.extraRuns,
          isLegal,
          isWicket: outcome.isWicket,
          dismissalType: outcome.dismissalType,
          strikerOut: outcome.strikerOut,
        };

        // Save to PostgreSQL BEFORE publishing to EventBus.
        const saved = await ctx.saveBallAndUpdateMatch(newBall, {
          currentCycle: crease.cycle,
          currentInnings: crease.innings,
          battingTeam: crease.battingTeam,
          bowlingTeam: crease.bowlingTeam,
        });

        const updatedCycleBalls =
          latestBall && latestBall.cycle === crease.cycle
            ? [...cycleBalls, saved]
            : [saved];
        this.cycleCache = {
          cycle: crease.cycle,
          lastSeq: saved.seq,
          balls: updatedCycleBalls,
        };
        const card = reduce(updatedCycleBalls, crease.cycle);
        const currentInn = card.current;
        const maxLegalBalls = match.oversPerInnings * BALLS_PER_OVER;
        const chased =
          currentInn !== null &&
          currentInn.innings === 2 &&
          card.target !== null &&
          currentInn.runs >= card.target;
        const inningsCompleted =
          currentInn !== null &&
          (currentInn.wickets >= MAX_WICKETS ||
            currentInn.legalBalls >= maxLegalBalls ||
            chased);
        const overCompleted =
          (isLegal && nextLegalInOver >= BALLS_PER_OVER) || inningsCompleted;
        const cycleCompleted =
          inningsCompleted && currentInn !== null && currentInn.innings === 2;

        return {
          ball: saved,
          overCompleted,
          inningsCompleted,
          cycleCompleted,
          completedCycleBalls: inningsCompleted ? updatedCycleBalls : [],
        };
      });

      if (!locked.acquired) {
        return { event: null, nextDelayMs: 250 };
      }
      if (!locked.result) {
        return { event: null, nextDelayMs: retryAfterMs };
      }

      const b = locked.result.ball;
      const event = toBallWsEvent({
        ...b,
        commentary: b.commentary ?? formatQuickTemplate(b),
      });
      // Transaction is committed; publish now. Log & continue if Redis is temporarily down.
      try {
        await this.eventBus.publish(this.matchId, event);
      } catch (err) {
        console.error(
          `[simulator] publish failed for seq=${event.seq} (ball saved in DB; will backfill on reconnect):`,
          err instanceof Error ? err.message : err
        );
      }

      if (this.onBallPersisted) {
        void Promise.resolve(
          this.onBallPersisted({
            ball: locked.result.ball,
            event,
            overCompleted: locked.result.overCompleted,
            inningsCompleted: locked.result.inningsCompleted,
            cycleCompleted: locked.result.cycleCompleted,
            completedCycleBalls: locked.result.completedCycleBalls,
          })
        ).catch((err) => {
          console.error("[simulator] post-ball hook failed:", err);
        });
      }

      return { event, nextDelayMs: this.intervalMs };
    } finally {
      this.inFlight = false;
    }
  }
}

function formatQuickTemplate(ball: BallRecord): string {
  const ov = `${ball.over}.${ball.ballNumber}`;
  if (ball.isWicket) {
    const how = (ball.dismissalType ?? "BOWLED").toLowerCase().replace("_", " ");
    return `${ov} WICKET! ${ball.batter} is ${how}, bowled by ${ball.bowler}.`;
  }
  if (ball.extraType === "WIDE") return `${ov} Wide ball from ${ball.bowler}, ${ball.extraRuns} extra.`;
  if (ball.extraType === "NO_BALL") return `${ov} No ball from ${ball.bowler}, ${ballTotalRuns(ball)} total runs.`;
  if (ball.extraType === "BYE") return `${ov} ${ball.extraRuns} bye taken off ${ball.bowler}.`;
  if (ball.extraType === "LEG_BYE") return `${ov} ${ball.extraRuns} leg bye against ${ball.bowler}.`;
  if (ball.batterRuns === 6) return `${ov} SIX! ${ball.batter} launches ${ball.bowler} over the rope.`;
  if (ball.batterRuns === 4) return `${ov} FOUR! ${ball.batter} sends ${ball.bowler} to the fence.`;
  if (ball.batterRuns === 0) return `${ov} Dot ball from ${ball.bowler} to ${ball.batter}.`;
  return `${ov} ${ball.batter} takes ${ball.batterRuns} off ${ball.bowler}.`;
}
