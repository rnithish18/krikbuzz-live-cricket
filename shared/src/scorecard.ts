import {
  BALLS_PER_OVER,
  OVER_START,
  type DismissalType,
  type ExtraType,
  type PredictionBucket,
} from "./constants.js";
import type { BallRecord } from "./types.js";

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  isOut: boolean;
  dismissalType: DismissalType | null;
  dismissalBowler: string | null;
  strikeRate: number;
}

export interface BowlerStats {
  name: string;
  legalBalls: number;
  maidens: number;
  oversDisplay: string;
  runsConceded: number;
  wickets: number;
  wides: number;
  noBalls: number;
  economy: number;
}

export interface FallOfWicket {
  wicketNumber: number;
  runs: number;
  oversDisplay: string;
  batter: string;
  dismissalType: DismissalType;
  bowler: string;
  seq: number;
}

export interface OverSummary {
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  isComplete: boolean;
  bucket: PredictionBucket;
  balls: BallRecord[];
}

export interface ExtrasBreakdown {
  total: number;
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
}

export interface PartnershipStats {
  runs: number;
  balls: number;
  startSeq: number | null;
}

export interface InningsScorecard {
  innings: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  completedOvers: number;
  ballsInOver: number;
  oversDisplay: string;
  runRate: number;
  fours: number;
  sixes: number;
  extras: ExtrasBreakdown;
  batters: BatterStats[];
  bowlers: BowlerStats[];
  overs: OverSummary[];
  fallOfWickets: FallOfWicket[];
  partnership: PartnershipStats;
  currentBatter: string | null;
  currentNonStriker: string | null;
  currentBowler: string | null;
  lastBall: BallRecord | null;
  recentBalls: BallRecord[];
}

export interface MatchScorecard {
  cycle: number;
  currentInnings: number;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  oversDisplay: string;
  runRate: number;
  target: number | null;
  lastSeq: number;
  innings: InningsScorecard[];
  current: InningsScorecard | null;
}

export function isBallLegal(extraType: ExtraType): boolean {
  return extraType !== "WIDE" && extraType !== "NO_BALL";
}

export function isBowlerWicket(
  isWicket: boolean,
  dismissalType: DismissalType | null
): boolean {
  return isWicket && dismissalType !== "RUN_OUT";
}

export function ballTotalRuns(
  ball: Pick<BallRecord, "batterRuns" | "extraRuns">
): number {
  return ball.batterRuns + ball.extraRuns;
}

export function formatOvers(legalBalls: number): string {
  const completed = Math.floor(legalBalls / BALLS_PER_OVER);
  const rem = legalBalls % BALLS_PER_OVER;
  return `${completed}.${rem}`;
}

export function computeRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return (runs * 6) / legalBalls;
}

export function bucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
}

export function scorePredictionBucket(
  predicted: PredictionBucket,
  actualRuns: number
): number {
  const order: PredictionBucket[] = ["0-5", "6-10", "11+"];
  const actualBucket = bucketForRuns(actualRuns);
  const diff = Math.abs(order.indexOf(predicted) - order.indexOf(actualBucket));
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

/**
 * Single source of truth for cricket scorecard reduction.
 * Used identically by server and client.
 */
export function reduce(
  balls: readonly BallRecord[],
  targetCycle?: number
): MatchScorecard {
  if (balls.length === 0) {
    return {
      cycle: targetCycle ?? 1,
      currentInnings: 1,
      totalRuns: 0,
      wickets: 0,
      legalBalls: 0,
      oversDisplay: "0.0",
      runRate: 0,
      target: null,
      lastSeq: 0,
      innings: [],
      current: null,
    };
  }

  const sorted = [...balls].sort((a, b) => a.seq - b.seq);
  const lastSeq = sorted[sorted.length - 1]!.seq;
  const activeCycle = targetCycle ?? sorted[sorted.length - 1]!.cycle;
  const cycleBalls = sorted.filter((b) => b.cycle === activeCycle);

  if (cycleBalls.length === 0) {
    return {
      cycle: activeCycle,
      currentInnings: 1,
      totalRuns: 0,
      wickets: 0,
      legalBalls: 0,
      oversDisplay: "0.0",
      runRate: 0,
      target: null,
      lastSeq,
      innings: [],
      current: null,
    };
  }

  const byInnings = new Map<number, BallRecord[]>();
  for (const ball of cycleBalls) {
    const list = byInnings.get(ball.innings);
    if (list) list.push(ball);
    else byInnings.set(ball.innings, [ball]);
  }

  const inningsNumbers = [...byInnings.keys()].sort((a, b) => a - b);
  const inningsCards = inningsNumbers.map((inn) =>
    reduceInnings(inn, byInnings.get(inn) ?? [])
  );

  const current = inningsCards[inningsCards.length - 1] ?? null;
  const firstInnings = inningsCards.find((i) => i.innings === 1);
  const target =
    current && current.innings === 2 && firstInnings
      ? firstInnings.runs + 1
      : null;

  return {
    cycle: activeCycle,
    currentInnings: current?.innings ?? 1,
    totalRuns: current?.runs ?? 0,
    wickets: current?.wickets ?? 0,
    legalBalls: current?.legalBalls ?? 0,
    oversDisplay: current?.oversDisplay ?? "0.0",
    runRate: current?.runRate ?? 0,
    target,
    lastSeq,
    innings: inningsCards,
    current,
  };
}

function reduceInnings(
  innings: number,
  balls: readonly BallRecord[]
): InningsScorecard {
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let fours = 0;
  let sixes = 0;
  const extras: ExtrasBreakdown = {
    total: 0,
    wides: 0,
    noBalls: 0,
    byes: 0,
    legByes: 0,
  };

  let pRuns = 0;
  let pBalls = 0;
  let pStartSeq: number | null = balls.length > 0 ? balls[0]!.seq : null;

  const battersMap = new Map<
    string,
    {
      name: string;
      runs: number;
      balls: number;
      fours: number;
      sixes: number;
      isOut: boolean;
      dismissalType: DismissalType | null;
      dismissalBowler: string | null;
    }
  >();

  const bowlersMap = new Map<
    string,
    {
      name: string;
      legalBalls: number;
      maidens: number;
      runsConceded: number;
      wickets: number;
      wides: number;
      noBalls: number;
    }
  >();

  const oversMap = new Map<number, BallRecord[]>();
  const fallOfWickets: FallOfWicket[] = [];

  const ensureBatter = (name: string) => {
    let entry = battersMap.get(name);
    if (!entry) {
      entry = {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        isOut: false,
        dismissalType: null,
        dismissalBowler: null,
      };
      battersMap.set(name, entry);
    }
    return entry;
  };

  const ensureBowler = (name: string) => {
    let entry = bowlersMap.get(name);
    if (!entry) {
      entry = {
        name,
        legalBalls: 0,
        maidens: 0,
        runsConceded: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
      };
      bowlersMap.set(name, entry);
    }
    return entry;
  };

  for (const ball of balls) {
    const legal = isBallLegal(ball.extraType);
    const total = ballTotalRuns(ball);
    // Byes and leg byes (and wides) never credit batter runs.
    const countsForBatter =
      ball.extraType === "NONE" || ball.extraType === "NO_BALL";
    const batterRunCredit = countsForBatter ? ball.batterRuns : 0;

    runs += total;
    if (legal) {
      legalBalls += 1;
      pBalls += 1;
    }

    extras.total += ball.extraRuns;
    if (ball.extraType === "WIDE") extras.wides += ball.extraRuns;
    else if (ball.extraType === "NO_BALL") extras.noBalls += ball.extraRuns;
    else if (ball.extraType === "BYE") extras.byes += ball.extraRuns;
    else if (ball.extraType === "LEG_BYE") extras.legByes += ball.extraRuns;

    const batter = ensureBatter(ball.batter);
    ensureBatter(ball.nonStriker);
    if (ball.extraType !== "WIDE") {
      batter.balls += 1;
    }
    if (countsForBatter) {
      batter.runs += batterRunCredit;
      if (batterRunCredit === 4) {
        batter.fours += 1;
        fours += 1;
      } else if (batterRunCredit === 6) {
        batter.sixes += 1;
        sixes += 1;
      }
    }

    const bowler = ensureBowler(ball.bowler);
    if (legal) bowler.legalBalls += 1;
    if (ball.extraType === "WIDE") {
      bowler.wides += 1;
      bowler.runsConceded += ball.extraRuns;
    } else if (ball.extraType === "NO_BALL") {
      bowler.noBalls += 1;
      bowler.runsConceded += batterRunCredit + ball.extraRuns;
    } else if (ball.extraType === "NONE") {
      bowler.runsConceded += batterRunCredit;
    }
    // Byes and leg byes are NOT charged to the bowler.

    if (ball.isWicket) {
      wickets += 1;
      if (isBowlerWicket(true, ball.dismissalType)) {
        bowler.wickets += 1;
      }
      const outName = ball.strikerOut === false ? ball.nonStriker : ball.batter;
      const outBatter = ensureBatter(outName);
      const dType = ball.dismissalType ?? "BOWLED";
      outBatter.isOut = true;
      outBatter.dismissalType = dType;
      outBatter.dismissalBowler = dType === "RUN_OUT" ? null : ball.bowler;
      fallOfWickets.push({
        wicketNumber: wickets,
        runs,
        oversDisplay: formatOvers(legalBalls),
        batter: outName,
        dismissalType: dType,
        bowler: ball.bowler,
        seq: ball.seq,
      });
      pRuns = 0;
      pBalls = 0;
      pStartSeq = null;
    } else {
      if (pStartSeq === null) pStartSeq = ball.seq;
      pRuns += total;
    }

    const overList = oversMap.get(ball.over);
    if (overList) overList.push(ball);
    else oversMap.set(ball.over, [ball]);
  }

  const batters: BatterStats[] = [...battersMap.values()].map((b) => ({
    ...b,
    strikeRate: b.balls === 0 ? 0 : (b.runs * 100) / b.balls,
  }));

  const overKeys = [...oversMap.keys()].sort((a, b) => a - b);
  const overs: OverSummary[] = overKeys.map((overNum) => {
    const overBalls = oversMap.get(overNum) ?? [];
    const overRuns = overBalls.reduce((sum, b) => sum + ballTotalRuns(b), 0);
    const overWickets = overBalls.filter((b) => b.isWicket).length;
    const overLegalBalls = overBalls.filter((b) => isBallLegal(b.extraType)).length;

    // Credit maiden for a complete 6-legal-ball single-bowler over with 0 runs charged to the bowler.
    // Byes and leg byes do not spoil a maiden in standard cricket scoring.
    if (overLegalBalls >= BALLS_PER_OVER && overBalls.length > 0) {
      const bowlersInOver = new Set(overBalls.map((b) => b.bowler));
      if (bowlersInOver.size === 1) {
        const chargedRuns = overBalls.reduce((sum, b) => {
          if (b.extraType === "WIDE") return sum + b.extraRuns;
          if (b.extraType === "NO_BALL") return sum + b.batterRuns + b.extraRuns;
          if (b.extraType === "NONE") return sum + b.batterRuns;
          return sum;
        }, 0);
        if (chargedRuns === 0) {
          const bw = bowlersMap.get(overBalls[0]!.bowler);
          if (bw) bw.maidens += 1;
        }
      }
    }

    return {
      over: overNum,
      runs: overRuns,
      wickets: overWickets,
      legalBalls: overLegalBalls,
      isComplete:
        overLegalBalls >= BALLS_PER_OVER ||
        (overNum >= OVER_START && wickets >= 10 && overNum === overKeys[overKeys.length - 1]),
      bucket: bucketForRuns(overRuns),
      balls: overBalls,
    };
  });

  const bowlers: BowlerStats[] = [...bowlersMap.values()].map((bw) => ({
    ...bw,
    oversDisplay: formatOvers(bw.legalBalls),
    economy: computeRunRate(bw.runsConceded, bw.legalBalls),
  }));

  const lastBall = balls.length > 0 ? balls[balls.length - 1]! : null;

  return {
    innings,
    runs,
    wickets,
    legalBalls,
    completedOvers: Math.floor(legalBalls / BALLS_PER_OVER),
    ballsInOver: legalBalls % BALLS_PER_OVER,
    oversDisplay: formatOvers(legalBalls),
    runRate: computeRunRate(runs, legalBalls),
    fours,
    sixes,
    extras,
    batters,
    bowlers,
    overs,
    fallOfWickets,
    partnership: {
      runs: pRuns,
      balls: pBalls,
      startSeq: pStartSeq,
    },
    currentBatter: lastBall?.batter ?? null,
    currentNonStriker: lastBall?.nonStriker ?? null,
    currentBowler: lastBall?.bowler ?? null,
    lastBall,
    recentBalls: balls.slice(-12),
  };
}
