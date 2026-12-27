import { BALLS_PER_OVER, MAX_WICKETS } from "./constants.js";
import {
  ballTotalRuns,
  computeRunRate,
  isBallLegal,
  type BatterStats,
  type BowlerStats,
  type MatchScorecard,
} from "./scorecard.js";
import type { BallRecord } from "./types.js";

export const REACTION_CODES = [
  "SIX",
  "OUT",
  "WOW",
  "FIRE",
  "OMG",
  "CLUTCH",
  "GOAT",
  "INSANE",
] as const;
export type ReactionCode = (typeof REACTION_CODES)[number];

export interface MomentumSnapshot {
  /** -100 (bowling side firmly on top) to +100 (batting side firmly on top). */
  index: number;
  label: "Batting Surge" | "Balanced" | "Bowling Pressure";
  recentRuns: number;
  recentBalls: number;
  recentWickets: number;
  recentRunRate: number;
  overallRunRate: number;
  reasons: string[];
}

export interface WinProbabilitySnapshot {
  battingPct: number;
  bowlingPct: number;
  confidence: "Low" | "Medium" | "High";
  isEstimate: true;
  model: string;
  factors: string[];
  updatedAtSeq: number;
}

export type MatchMomentKind =
  | "SIX"
  | "FOUR"
  | "WICKET"
  | "FIFTY"
  | "CENTURY"
  | "BIG_OVER"
  | "PARTNERSHIP";

export interface MatchMoment {
  id: string;
  kind: MatchMomentKind;
  title: string;
  detail: string;
  seq: number;
  receipts: number[];
  over: number;
  ballNumber: number;
  innings: number;
  timestamp: string;
}

export interface PlayerComparisonStats {
  name: string;
  batting: BatterStats | null;
  bowling: (BowlerStats & { dotBallPct: number }) | null;
}

export interface WhatIfDelta {
  nextOvers: number;
  addedRuns: number;
  addedWickets: number;
}

export interface WhatIfResult {
  isHypothetical: true;
  projectedRuns: number;
  projectedWickets: number;
  projectedOvers: string;
  projectedRunRate: number;
  projectedRequiredRate: number | null;
  runsRemaining: number | null;
  ballsRemaining: number;
  winProbability: WinProbabilitySnapshot;
  summary: string;
}

export function xpToLevel(xp: number): {
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPct: number;
} {
  const safeXp = Math.max(0, Math.floor(xp));
  const perLevel = 150;
  const level = Math.floor(safeXp / perLevel) + 1;
  const currentLevelXp = safeXp % perLevel;
  return {
    level,
    currentLevelXp,
    nextLevelXp: perLevel,
    progressPct: Math.min(100, Math.round((currentLevelXp / perLevel) * 100)),
  };
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  target: number;
  metric:
    | "predictions"
    | "exact"
    | "streak"
    | "chat"
    | "polls"
    | "xp"
    | "points";
}

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  { id: "six-sense", title: "SIX SENSE", description: "Submit 5 over predictions", target: 5, metric: "predictions" },
  { id: "wicket-hunter", title: "WICKET HUNTER", description: "Hit 1 exact over prediction (10 pts)", target: 1, metric: "exact" },
  { id: "prediction-master", title: "PREDICTION MASTER", description: "Earn 50 total prediction points", target: 50, metric: "points" },
  { id: "streak-king", title: "STREAK KING", description: "Reach a 3-over scoring streak", target: 3, metric: "streak" },
  { id: "match-marathon", title: "MATCH MARATHON", description: "Submit 15 over predictions", target: 15, metric: "predictions" },
  { id: "cricket-iq", title: "CRICKET IQ", description: "Vote in 2 live fan polls", target: 2, metric: "polls" },
  { id: "moment-master", title: "MOMENT MASTER", description: "Post 5 moderated chat messages", target: 5, metric: "chat" },
  { id: "fan-legend", title: "FAN LEGEND", description: "Reach 600 Fan XP", target: 600, metric: "xp" },
] as const;

export function computeAchievements(counts: {
  predictions: number;
  exact: number;
  streak: number;
  chat: number;
  polls: number;
  xp: number;
  points: number;
}) {
  return ACHIEVEMENTS.map((def) => {
    const progress = counts[def.metric] ?? 0;
    return {
      ...def,
      progress: Math.min(progress, def.target),
      unlocked: progress >= def.target,
    };
  });
}

/**
 * Transparent, documented momentum calculation from actual recent deliveries.
 */
export function computeMomentum(
  scorecard: MatchScorecard,
  oversPerInnings: number
): MomentumSnapshot {
  const inn = scorecard.current;
  if (!inn || inn.legalBalls === 0) {
    return {
      index: 0,
      label: "Balanced",
      recentRuns: 0,
      recentBalls: 0,
      recentWickets: 0,
      recentRunRate: 0,
      overallRunRate: 0,
      reasons: ["Waiting for deliveries to measure momentum."],
    };
  }

  const allBalls = inn.overs.flatMap((o) => o.balls);
  const windowBalls = allBalls.slice(-12);
  const recentRuns = windowBalls.reduce((s, b) => s + ballTotalRuns(b), 0);
  const recentLegal = windowBalls.filter((b) => isBallLegal(b.extraType)).length;
  const recentWickets = windowBalls.filter((b) => b.isWicket).length;
  const recentRunRate = computeRunRate(recentRuns, recentLegal || windowBalls.length);

  let raw = (recentRunRate - inn.runRate) * 9 + (recentRunRate - 8) * 5 - recentWickets * 24;
  const reasons: string[] = [];

  if (recentRunRate > inn.runRate + 1.5) {
    reasons.push(
      `Last ${windowBalls.length} balls going at ${recentRunRate.toFixed(2)} rpo (above ${inn.runRate.toFixed(2)} CRR)`
    );
  } else if (recentRunRate + 1.5 < inn.runRate) {
    reasons.push(
      `Scoring slowed to ${recentRunRate.toFixed(2)} rpo vs ${inn.runRate.toFixed(2)} CRR`
    );
  } else {
    reasons.push(
      `Recent rate (${recentRunRate.toFixed(2)} rpo) tracks innings rate (${inn.runRate.toFixed(2)} rpo)`
    );
  }

  if (recentWickets > 0) {
    reasons.push(`${recentWickets} wicket${recentWickets === 1 ? "" : "s"} in last ${windowBalls.length} deliveries`);
  }

  if (scorecard.target !== null) {
    const ballsLeft = Math.max(0, oversPerInnings * BALLS_PER_OVER - inn.legalBalls);
    const runsNeeded = Math.max(0, scorecard.target - inn.runs);
    const rrr = ballsLeft > 0 ? (runsNeeded * 6) / ballsLeft : runsNeeded > 0 ? 99 : 0;
    if (rrr <= recentRunRate) {
      raw += 12;
      reasons.push(`Chase ahead: RRR ${rrr.toFixed(2)} vs recent ${recentRunRate.toFixed(2)}`);
    } else if (rrr > recentRunRate + 2.5) {
      raw -= 14;
      reasons.push(`Required rate climbing (${rrr.toFixed(2)} rpo)`);
    }
  }

  const index = Math.max(-100, Math.min(100, Math.round(raw)));
  const label =
    index >= 18 ? "Batting Surge" : index <= -18 ? "Bowling Pressure" : "Balanced";

  return {
    index,
    label,
    recentRuns,
    recentBalls: windowBalls.length,
    recentWickets,
    recentRunRate: Number(recentRunRate.toFixed(2)),
    overallRunRate: Number(inn.runRate.toFixed(2)),
    reasons,
  };
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

/**
 * Documented heuristic logistic win-probability ESTIMATE.
 * Clearly marked isEstimate=true — never presented as official fact.
 */
export function computeWinProbability(
  scorecard: MatchScorecard,
  oversPerInnings: number,
  battingTeam: string,
  bowlingTeam: string
): WinProbabilitySnapshot {
  const inn = scorecard.current;
  const maxBalls = oversPerInnings * BALLS_PER_OVER;

  if (!inn || inn.legalBalls === 0) {
    return {
      battingPct: 50,
      bowlingPct: 50,
      confidence: "Low",
      isEstimate: true,
      model: "logistic-resource-v1 (estimate)",
      factors: ["Even baseline before first ball is bowled."],
      updatedAtSeq: scorecard.lastSeq,
    };
  }

  const wicketsLeft = Math.max(0, MAX_WICKETS - inn.wickets);
  const ballsLeft = Math.max(0, maxBalls - inn.legalBalls);
  const factors: string[] = [];

  if (scorecard.target !== null && inn.innings === 2) {
    const runsNeeded = scorecard.target - inn.runs;
    if (runsNeeded <= 0) {
      return {
        battingPct: 100,
        bowlingPct: 0,
        confidence: "High",
        isEstimate: true,
        model: "logistic-resource-v1 (estimate)",
        factors: [`${battingTeam} reached target ${scorecard.target}.`],
        updatedAtSeq: scorecard.lastSeq,
      };
    }
    if (wicketsLeft === 0 || ballsLeft === 0) {
      return {
        battingPct: 0,
        bowlingPct: 100,
        confidence: "High",
        isEstimate: true,
        model: "logistic-resource-v1 (estimate)",
        factors: [`${bowlingTeam} defended target ${scorecard.target} (${runsNeeded} short).`],
        updatedAtSeq: scorecard.lastSeq,
      };
    }

    const rrr = (runsNeeded * 6) / ballsLeft;
    const crr = inn.runRate;
    const wicketFactor = (wicketsLeft - 5) * 0.34;
    const rateFactor = (crr - rrr) * 0.42;
    const pressureFactor = runsNeeded > ballsLeft * 2.2 ? -1.4 : 0;
    const p = sigmoid(0.25 + rateFactor + wicketFactor + pressureFactor);
    const battingPct = Math.max(2, Math.min(98, Math.round(p * 100)));

    factors.push(`Need ${runsNeeded} off ${ballsLeft} balls (RRR ${rrr.toFixed(2)})`);
    factors.push(`${wicketsLeft} wickets in hand`);
    factors.push(`CRR ${crr.toFixed(2)} vs RRR ${rrr.toFixed(2)}`);

    const confidence =
      inn.legalBalls >= 48 ? "High" : inn.legalBalls >= 18 ? "Medium" : "Low";
    return {
      battingPct,
      bowlingPct: 100 - battingPct,
      confidence,
      isEstimate: true,
      model: "logistic-resource-v1 (estimate)",
      factors,
      updatedAtSeq: scorecard.lastSeq,
    };
  }

  // First innings: compare projected T20 score against 165 par baseline.
  const oversFaced = inn.legalBalls / BALLS_PER_OVER;
  const parRate = 165 / oversPerInnings;
  const projected =
    oversFaced > 0 ? inn.runs + (ballsLeft / BALLS_PER_OVER) * (inn.runRate * 0.6 + parRate * 0.4) * (0.65 + (wicketsLeft / 10) * 0.45) : 165;
  const z = (projected - 165) / 28 + (wicketsLeft - 6) * 0.14;
  const battingPct = Math.max(10, Math.min(90, Math.round(sigmoid(z) * 100)));

  factors.push(`Projected total ~${Math.round(projected)} vs 165 T20 par`);
  factors.push(`CRR ${inn.runRate.toFixed(2)} with ${wicketsLeft} wickets in hand`);

  return {
    battingPct,
    bowlingPct: 100 - battingPct,
    confidence: inn.legalBalls >= 36 ? "Medium" : "Low",
    isEstimate: true,
    model: "logistic-resource-v1 (estimate)",
    factors,
    updatedAtSeq: scorecard.lastSeq,
  };
}

export function computeMatchMoments(balls: readonly BallRecord[]): MatchMoment[] {
  if (balls.length === 0) return [];
  const sorted = [...balls].sort((a, b) => a.seq - b.seq);
  const moments: MatchMoment[] = [];
  const batterRuns = new Map<string, number>();
  const crossed50 = new Set<string>();
  const crossed100 = new Set<string>();
  const overRuns = new Map<string, { runs: number; seqs: number[]; over: number; innings: number; ts: string }>();
  let pRuns = 0;
  let pSeqs: number[] = [];
  let p50Done = false;
  let lastInnings = sorted[0]!.innings;

  for (const b of sorted) {
    if (b.innings !== lastInnings) {
      lastInnings = b.innings;
      pRuns = 0;
      pSeqs = [];
      p50Done = false;
    }

    const total = ballTotalRuns(b);
    const overKey = `${b.cycle}:${b.innings}:${b.over}`;
    const o = overRuns.get(overKey) ?? {
      runs: 0,
      seqs: [],
      over: b.over,
      innings: b.innings,
      ts: b.timestamp,
    };
    o.runs += total;
    o.seqs.push(b.seq);
    o.ts = b.timestamp;
    overRuns.set(overKey, o);

    if (b.isWicket) {
      moments.push({
        id: `w-${b.seq}`,
        kind: "WICKET",
        title: `WICKET · ${b.batter}`,
        detail: `${(b.dismissalType ?? "OUT").replace("_", " ")} off ${b.bowler} (${b.over}.${b.ballNumber})`,
        seq: b.seq,
        receipts: [b.seq],
        over: b.over,
        ballNumber: b.ballNumber,
        innings: b.innings,
        timestamp: b.timestamp,
      });
      pRuns = 0;
      pSeqs = [];
      p50Done = false;
    } else {
      pRuns += total;
      pSeqs.push(b.seq);
      if (pRuns >= 50 && !p50Done) {
        p50Done = true;
        moments.push({
          id: `p50-${b.seq}`,
          kind: "PARTNERSHIP",
          title: `50+ PARTNERSHIP`,
          detail: `${b.batter} & ${b.nonStriker} reach ${pRuns} runs`,
          seq: b.seq,
          receipts: pSeqs.slice(-6),
          over: b.over,
          ballNumber: b.ballNumber,
          innings: b.innings,
          timestamp: b.timestamp,
        });
      }
    }

    if (b.extraType === "NONE" || b.extraType === "NO_BALL") {
      const bKey = `${b.cycle}:${b.innings}:${b.batter}`;
      const prev = batterRuns.get(bKey) ?? 0;
      const next = prev + b.batterRuns;
      batterRuns.set(bKey, next);

      if (b.batterRuns === 6) {
        moments.push({
          id: `6-${b.seq}`,
          kind: "SIX",
          title: `SIX · ${b.batter}`,
          detail: `Six off ${b.bowler} at ${b.over}.${b.ballNumber}`,
          seq: b.seq,
          receipts: [b.seq],
          over: b.over,
          ballNumber: b.ballNumber,
          innings: b.innings,
          timestamp: b.timestamp,
        });
      } else if (b.batterRuns === 4) {
        moments.push({
          id: `4-${b.seq}`,
          kind: "FOUR",
          title: `FOUR · ${b.batter}`,
          detail: `Four off ${b.bowler} at ${b.over}.${b.ballNumber}`,
          seq: b.seq,
          receipts: [b.seq],
          over: b.over,
          ballNumber: b.ballNumber,
          innings: b.innings,
          timestamp: b.timestamp,
        });
      }

      if (next >= 50 && !crossed50.has(bKey)) {
        crossed50.add(bKey);
        moments.push({
          id: `50-${b.seq}`,
          kind: "FIFTY",
          title: `HALF-CENTURY · ${b.batter}`,
          detail: `Reached ${next} runs in innings ${b.innings}`,
          seq: b.seq,
          receipts: [b.seq],
          over: b.over,
          ballNumber: b.ballNumber,
          innings: b.innings,
          timestamp: b.timestamp,
        });
      }
      if (next >= 100 && !crossed100.has(bKey)) {
        crossed100.add(bKey);
        moments.push({
          id: `100-${b.seq}`,
          kind: "CENTURY",
          title: `CENTURY · ${b.batter}`,
          detail: `Reached ${next} runs in innings ${b.innings}`,
          seq: b.seq,
          receipts: [b.seq],
          over: b.over,
          ballNumber: b.ballNumber,
          innings: b.innings,
          timestamp: b.timestamp,
        });
      }
    }
  }

  for (const [, ov] of overRuns) {
    if (ov.runs >= 15) {
      moments.push({
        id: `big-${ov.innings}-${ov.over}-${ov.seqs[ov.seqs.length - 1]}`,
        kind: "BIG_OVER",
        title: `BIG OVER · ${ov.runs} RUNS`,
        detail: `Innings ${ov.innings} Over ${ov.over}`,
        seq: ov.seqs[ov.seqs.length - 1]!,
        receipts: ov.seqs.slice(0, 8),
        over: ov.over,
        ballNumber: 6,
        innings: ov.innings,
        timestamp: ov.ts,
      });
    }
  }

  return moments.sort((a, b) => b.seq - a.seq);
}

export function computePlayerFaceOff(
  balls: readonly BallRecord[],
  scorecard: MatchScorecard,
  playerName: string
): PlayerComparisonStats {
  const allBatters = scorecard.innings.flatMap((i) => i.batters);
  const allBowlers = scorecard.innings.flatMap((i) => i.bowlers);

  const batting = allBatters.find((b) => b.name === playerName) ?? null;
  const bowlRaw = allBowlers.find((b) => b.name === playerName) ?? null;

  let bowling: (BowlerStats & { dotBallPct: number }) | null = null;
  if (bowlRaw) {
    const bowlBalls = balls.filter(
      (b) => b.cycle === scorecard.cycle && b.bowler === playerName && isBallLegal(b.extraType)
    );
    const dotBalls = bowlBalls.filter((b) => ballTotalRuns(b) === 0).length;
    bowling = {
      ...bowlRaw,
      dotBallPct:
        bowlBalls.length > 0 ? Math.round((dotBalls / bowlBalls.length) * 100) : 0,
    };
  }

  return { name: playerName, batting, bowling };
}

/**
 * Pure, read-only hypothetical What-If simulator. Never modifies real match data.
 */
export function simulateWhatIf(
  scorecard: MatchScorecard,
  oversPerInnings: number,
  battingTeam: string,
  bowlingTeam: string,
  delta: WhatIfDelta
): WhatIfResult {
  const maxBalls = oversPerInnings * BALLS_PER_OVER;
  const curLegal = scorecard.current?.legalBalls ?? 0;
  const curRuns = scorecard.current?.runs ?? 0;
  const curWkts = scorecard.current?.wickets ?? 0;

  const addedBalls = Math.max(0, Math.round(delta.nextOvers * BALLS_PER_OVER));
  const projectedLegal = Math.min(maxBalls, curLegal + addedBalls);
  const projectedRuns = Math.max(0, curRuns + Math.max(0, Math.round(delta.addedRuns)));
  const projectedWickets = Math.min(MAX_WICKETS, curWkts + Math.max(0, Math.round(delta.addedWickets)));
  const projectedRunRate = computeRunRate(projectedRuns, projectedLegal);
  const ballsRemaining = Math.max(0, maxBalls - projectedLegal);
  const runsRemaining =
    scorecard.target !== null ? Math.max(0, scorecard.target - projectedRuns) : null;
  const projectedRequiredRate =
    runsRemaining !== null && ballsRemaining > 0
      ? (runsRemaining * 6) / ballsRemaining
      : runsRemaining === 0
        ? 0
        : null;

  const fakeCard: MatchScorecard = {
    ...scorecard,
    totalRuns: projectedRuns,
    wickets: projectedWickets,
    legalBalls: projectedLegal,
    runRate: projectedRunRate,
    current: scorecard.current
      ? {
          ...scorecard.current,
          runs: projectedRuns,
          wickets: projectedWickets,
          legalBalls: projectedLegal,
          runRate: projectedRunRate,
        }
      : null,
  };

  const winProbability = computeWinProbability(
    fakeCard,
    oversPerInnings,
    battingTeam,
    bowlingTeam
  );

  const completed = Math.floor(projectedLegal / BALLS_PER_OVER);
  const rem = projectedLegal % BALLS_PER_OVER;
  const projectedOvers = `${completed}.${rem}`;

  const summary =
    runsRemaining !== null
      ? runsRemaining === 0
        ? `Hypothetical: Target ${scorecard.target} chased at ${projectedRuns}/${projectedWickets} (${projectedOvers} ov).`
        : `Hypothetical: ${projectedRuns}/${projectedWickets} after ${projectedOvers} ov — would need ${runsRemaining} off ${ballsRemaining} balls (RRR ${projectedRequiredRate?.toFixed(2) ?? "n/a"}).`
      : `Hypothetical: ${projectedRuns}/${projectedWickets} after ${projectedOvers} ov (CRR ${projectedRunRate.toFixed(2)}).`;

  return {
    isHypothetical: true,
    projectedRuns,
    projectedWickets,
    projectedOvers,
    projectedRunRate: Number(projectedRunRate.toFixed(2)),
    projectedRequiredRate:
      projectedRequiredRate !== null ? Number(projectedRequiredRate.toFixed(2)) : null,
    runsRemaining,
    ballsRemaining,
    winProbability,
    summary,
  };
}
