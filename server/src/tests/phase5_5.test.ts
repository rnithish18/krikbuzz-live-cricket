import express from "express";
import compression from "compression";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import {
  computeAchievements,
  computeMatchMoments,
  computeMomentum,
  computeWinProbability,
  reduce,
  simulateWhatIf,
  xpToLevel,
  type BallRecord,
  type MatchSummary,
} from "@krikbuzz/shared";
import { InMemoryEventBus } from "../realtime/event-bus.js";
import { createMatchRouter } from "../routes/match.routes.js";
import { createPredictionRouter } from "../routes/prediction.routes.js";
import { buildBallFacts, validateGroundedLine } from "../services/ai/grounding.js";
import type { MatchRepository } from "../services/match/match.repository.js";
import { PredictionService } from "../services/predictions/prediction.service.js";
import type { MatchSimulator } from "../services/simulator/simulator.service.js";
import { ALL_SIM_PLAYERS } from "../services/simulator/simulator.service.js";

function buildCrowdTestApp(opts: {
  matchExists: boolean;
  lockedBallExists: boolean;
  bucketRows: Array<{ bucket: string; _count: { _all: number } }>;
}) {
  const prisma = {
    match: {
      findUnique: vi.fn(async () =>
        opts.matchExists ? { id: "demo" } : null
      ),
    },
    ball: {
      findFirst: vi.fn(async () =>
        opts.lockedBallExists ? { id: "ball-1" } : null
      ),
    },
    prediction: {
      groupBy: vi.fn(async () => opts.bucketRows),
    },
  } as unknown as PrismaClient;

  const service = new PredictionService(prisma, new InMemoryEventBus());
  const app = express();
  app.use(express.json());
  app.use(
    "/api/matches",
    createPredictionRouter(service, (_req, res) => {
      res.status(401).json({ error: "Auth required" });
    })
  );
  return { app, prisma };
}

describe("Phase 5.5 — Crowd Meter reveal-after-lock regression", () => {
  it("rejects invalid cycle/innings/over query parameters with 400", async () => {
    const { app } = buildCrowdTestApp({
      matchExists: true,
      lockedBallExists: false,
      bucketRows: [],
    });

    const bad = await request(app).get(
      "/api/matches/demo/predictions/crowd?cycle=0&innings=1&over=2"
    );
    expect(bad.status).toBe(400);

    const badInn = await request(app).get(
      "/api/matches/demo/predictions/crowd?cycle=1&innings=3&over=2"
    );
    expect(badInn.status).toBe(400);

    const missing = await request(app).get(
      "/api/matches/demo/predictions/crowd"
    );
    expect(missing.status).toBe(400);
  });

  it("returns 404 when the match does not exist", async () => {
    const { app } = buildCrowdTestApp({
      matchExists: false,
      lockedBallExists: false,
      bucketRows: [],
    });

    const res = await request(app).get(
      "/api/matches/missing/predictions/crowd?cycle=1&innings=1&over=2"
    );
    expect(res.status).toBe(404);
  });

  it("hides bucket split (buckets: null) while the over is unlocked", async () => {
    const { app } = buildCrowdTestApp({
      matchExists: true,
      lockedBallExists: false,
      bucketRows: [
        { bucket: "0-5", _count: { _all: 2 } },
        { bucket: "6-10", _count: { _all: 3 } },
      ],
    });

    const res = await request(app).get(
      "/api/matches/demo/predictions/crowd?cycle=1&innings=1&over=5"
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      matchId: "demo",
      cycle: 1,
      innings: 1,
      over: 5,
      locked: false,
      total: 5,
      buckets: null,
    });
  });

  it("reveals bucket split once the first ball of the over is stored", async () => {
    const { app } = buildCrowdTestApp({
      matchExists: true,
      lockedBallExists: true,
      bucketRows: [
        { bucket: "0-5", _count: { _all: 1 } },
        { bucket: "11+", _count: { _all: 3 } },
      ],
    });

    const res = await request(app).get(
      "/api/matches/demo/predictions/crowd?cycle=1&innings=1&over=5"
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      matchId: "demo",
      cycle: 1,
      innings: 1,
      over: 5,
      locked: true,
      total: 4,
      buckets: {
        "0-5": 1,
        "6-10": 0,
        "11+": 3,
      },
    });
  });
});

describe("Phase 5.5 live audit — non-wicket dismissal grounding guard", () => {
  const dotBall: BallRecord = {
    matchId: "demo",
    seq: 295,
    cycle: 2,
    innings: 1,
    over: 8,
    ballNumber: 4,
    batter: "R. Menon",
    nonStriker: "S. Kulkarni",
    bowler: "V. Malhotra",
    batterRuns: 0,
    extraType: "NONE",
    extraRuns: 0,
    isWicket: false,
    dismissalType: null,
    strikerOut: true,
    timestamp: "2026-12-27T03:41:00.000Z",
  };

  it("rejects hallucinated 'out' / 'clean bowled' lines on non-wicket deliveries (live seq=295)", () => {
    const facts = buildBallFacts(dotBall, ALL_SIM_PLAYERS);
    expect(
      validateGroundedLine(
        "R. Menon again out, no runs, no extra, total 0 runs.",
        facts
      ).valid
    ).toBe(false);
    expect(
      validateGroundedLine("R. Menon clean bowled by V. Malhotra.", facts).valid
    ).toBe(false);
    expect(
      validateGroundedLine("WICKET for V. Malhotra against R. Menon.", facts).valid
    ).toBe(false);
  });

  it("allows 'out of' phrasing on non-wicket balls and dismissal words on wicket balls", () => {
    const singleBall: BallRecord = { ...dotBall, seq: 296, batterRuns: 1 };
    expect(
      validateGroundedLine(
        "R. Menon taps it out of the ring for 1 run off V. Malhotra.",
        buildBallFacts(singleBall, ALL_SIM_PLAYERS)
      ).valid
    ).toBe(true);

    expect(
      validateGroundedLine(
        "R. Menon scores zero off V. Malhotra, no wicket.",
        buildBallFacts(dotBall, ALL_SIM_PLAYERS)
      ).valid
    ).toBe(true);

    expect(
      validateGroundedLine(
        "R. Menon is bowled a wide, V. Malhotra adds one extra run.",
        buildBallFacts(
          { ...dotBall, extraType: "WIDE", extraRuns: 1 },
          ALL_SIM_PLAYERS
        )
      ).valid
    ).toBe(true);

    const wicketBall: BallRecord = {
      ...dotBall,
      seq: 297,
      isWicket: true,
      dismissalType: "CAUGHT",
    };
    expect(
      validateGroundedLine(
        "R. Menon is out, caught off V. Malhotra.",
        buildBallFacts(wicketBall, ALL_SIM_PLAYERS)
      ).valid
    ).toBe(true);
  });
});

describe("Phase 5.5 live audit — REST gzip compression & cycleStartSeq", () => {
  const sampleMatch: MatchSummary = {
    id: "demo",
    name: "Apex vs Metro",
    tournament: "Simulated T20",
    teamA: "Apex Strikers",
    teamB: "Metro Titans",
    teamAShort: "APX",
    teamBShort: "MTT",
    oversPerInnings: 20,
    isSimulated: true,
    label: "simulated",
    status: "LIVE",
    currentCycle: 2,
    currentInnings: 1,
    battingTeam: "Apex Strikers",
    bowlingTeam: "Metro Titans",
    simulatorEnabled: true,
  };

  const makeBall = (seq: number, cycle: number): BallRecord => ({
    matchId: "demo",
    seq,
    cycle,
    innings: 1,
    over: 1,
    ballNumber: ((seq - 1) % 6) + 1,
    batter: "A. Rao",
    nonStriker: "K. Verma",
    bowler: "G. Bhatia",
    batterRuns: 1,
    extraType: "NONE",
    extraRuns: 0,
    isWicket: false,
    dismissalType: null,
    strikerOut: true,
    commentary: `1.${((seq - 1) % 6) + 1} A. Rao takes 1 off G. Bhatia.`,
    commentarySource: "TEMPLATE",
    timestamp: "2026-12-27T03:41:00.000Z",
  });

  const allBalls = [
    ...Array.from({ length: 12 }, (_, i) => makeBall(i + 1, 1)),
    ...Array.from({ length: 6 }, (_, i) => makeBall(i + 13, 2)),
  ];

  const matchRepo = {
    listMatches: vi.fn(async () => [sampleMatch]),
    getMatch: vi.fn(async (id: string) => (id === "demo" ? sampleMatch : null)),
    getBallsForCycle: vi.fn(async (_id: string, cycle: number) =>
      allBalls.filter((b) => b.cycle === cycle)
    ),
    getBallsSince: vi.fn(async (_id: string, since: number) =>
      allBalls.filter((b) => b.seq > since)
    ),
  } as unknown as MatchRepository;

  const app = express();
  app.use(compression());
  app.use(express.json());
  app.use(
    "/api/matches",
    createMatchRouter(
      matchRepo,
      {} as MatchSimulator,
      (_req, _res, next) => next(),
      (_req, _res, next) => next()
    )
  );

  it("exposes additive cycleStartSeq on GET /api/matches while keeping since=0 contract intact", async () => {
    const matchesRes = await request(app).get("/api/matches");
    expect(matchesRes.status).toBe(200);
    expect(matchesRes.body.matches[0].cycleStartSeq).toBe(13);

    const since0 = await request(app)
      .get("/api/matches/demo/balls?since=0")
      .set("Accept-Encoding", "gzip");
    expect(since0.status).toBe(200);
    expect(since0.headers["content-encoding"]).toBe("gzip");
    expect(since0.body.balls).toHaveLength(18);
    expect(since0.body.balls[0].seq).toBe(1);
    expect(since0.body.balls[17].seq).toBe(18);
  });
});

describe("Transformation analytics — momentum, win prob, moments, what-if, XP", () => {
  const sampleBalls: BallRecord[] = Array.from({ length: 12 }, (_, i) => ({
    matchId: "demo",
    seq: i + 1,
    cycle: 1,
    innings: 1,
    over: Math.floor(i / 6) + 1,
    ballNumber: (i % 6) + 1,
    batter: "A. Rao",
    nonStriker: "K. Verma",
    bowler: "G. Bhatia",
    batterRuns: i === 2 ? 6 : i === 5 ? 4 : 2,
    extraType: "NONE",
    extraRuns: 0,
    isWicket: i === 8,
    dismissalType: i === 8 ? "CAUGHT" : null,
    strikerOut: true,
    timestamp: "2026-12-27T04:00:00.000Z",
  }));
  const card = reduce(sampleBalls, 1);

  it("computes bounded momentum, estimate-marked win probability, moments, what-if, and XP levels", () => {
    const mom = computeMomentum(card, 20);
    expect(mom.index).toBeGreaterThanOrEqual(-100);
    expect(mom.index).toBeLessThanOrEqual(100);
    expect(mom.reasons.length).toBeGreaterThan(0);

    const wp = computeWinProbability(card, 20, "Apex Strikers", "Metro Titans");
    expect(wp.isEstimate).toBe(true);
    expect(wp.battingPct + wp.bowlingPct).toBe(100);

    const moments = computeMatchMoments(sampleBalls);
    expect(moments.some((m) => m.kind === "SIX")).toBe(true);
    expect(moments.some((m) => m.kind === "FOUR")).toBe(true);
    expect(moments.some((m) => m.kind === "WICKET")).toBe(true);

    const wi = simulateWhatIf(card, 20, "Apex Strikers", "Metro Titans", {
      nextOvers: 2,
      addedRuns: 24,
      addedWickets: 1,
    });
    expect(wi.isHypothetical).toBe(true);
    expect(wi.projectedRuns).toBe(card.totalRuns + 24);
    expect(wi.projectedWickets).toBe(card.wickets + 1);

    const lvl = xpToLevel(310);
    expect(lvl.level).toBe(3);
    const ach = computeAchievements({
      predictions: 5,
      exact: 1,
      streak: 3,
      chat: 0,
      polls: 0,
      xp: 310,
      points: 50,
    });
    expect(ach.find((a) => a.id === "six-sense")?.unlocked).toBe(true);
    expect(ach.find((a) => a.id === "prediction-master")?.unlocked).toBe(true);
    expect(ach.find((a) => a.id === "fan-legend")?.unlocked).toBe(false);
  });
});
