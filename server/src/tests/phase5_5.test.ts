import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { InMemoryEventBus } from "../realtime/event-bus.js";
import { PredictionService } from "../services/predictions/prediction.service.js";
import { createPredictionRouter } from "../routes/prediction.routes.js";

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
