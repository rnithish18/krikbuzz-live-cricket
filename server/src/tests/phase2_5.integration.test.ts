import "dotenv/config";
import crypto from "node:crypto";
import http from "node:http";
import { WebSocket } from "ws";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  OVER_START,
  type BallWsEvent,
  type WsEvent,
} from "@krikbuzz/shared";
import { getPrisma, disconnectPrisma } from "../db/prisma.js";
import { createEventBus, RedisEventBus } from "../realtime/event-bus.js";
import { WsHub } from "../realtime/ws-hub.js";
import { PrismaUserRepository } from "../services/auth/user.repository.js";
import { AuthService } from "../services/auth/auth.service.js";
import { PrismaMatchRepository } from "../services/match/match.repository.js";
import { MatchSimulator } from "../services/simulator/simulator.service.js";

const DATABASE_URL = process.env.DATABASE_URL;
const REDIS_URL = process.env.REDIS_URL;

const describeLive =
  DATABASE_URL && REDIS_URL ? describe : describe.skip;

function waitForEvent<T extends WsEvent>(
  ws: WebSocket,
  predicate: (ev: WsEvent) => ev is T,
  timeoutMs = 5000
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off("message", onMsg);
      reject(new Error(`Timed out waiting for WS event after ${timeoutMs}ms`));
    }, timeoutMs);
    const onMsg = (raw: WebSocket.RawData) => {
      const ev = JSON.parse(raw.toString()) as WsEvent;
      if (predicate(ev)) {
        clearTimeout(timer);
        ws.off("message", onMsg);
        resolve(ev);
      }
    };
    ws.on("message", onMsg);
  });
}

function collectBalls(ws: WebSocket): BallWsEvent[] {
  const list: BallWsEvent[] = [];
  ws.on("message", (raw) => {
    const ev = JSON.parse(raw.toString()) as WsEvent;
    if (ev.type === "ball") list.push(ev);
  });
  return list;
}

describe("Production Redis enforcement", () => {
  it("refuses silent in-memory fallback when NODE_ENV=production and REDIS_URL is missing", async () => {
    await expect(createEventBus(undefined, "production")).rejects.toThrow(
      /REDIS_URL is required in production/
    );
  });

  it("throws when NODE_ENV=production and Redis is unreachable", async () => {
    await expect(
      createEventBus("redis://127.0.0.1:19999", "production")
    ).rejects.toThrow(/Redis is required in production/);
  });
});

describeLive("Phase 2.5 real PostgreSQL + Redis integration", () => {
  const runId = crypto.randomUUID().slice(0, 8);
  const testMatchId = `int-match-${runId}`;
  const testEmail = `int-${runId}@krikbuzz.local`;
  const prisma = getPrisma();

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    // Only remove synthetic rows created by this test run (scoped by unique ID).
    await prisma.ball.deleteMany({ where: { matchId: testMatchId } });
    await prisma.match.deleteMany({ where: { id: testMatchId } });
    await prisma.user.deleteMany({ where: { email: testEmail } });
    await disconnectPrisma();
  });

  it("persists users, ignores role on signup, and enforces DB uniqueness on real Postgres", async () => {
    const users = new PrismaUserRepository(prisma);
    const auth = new AuthService(users, {
      jwtSecret: "integration-test-secret-clearly-over-32-chars",
      jwtExpiresIn: "1h",
      bcryptRounds: 4,
    });

    const created = await auth.signup({
      email: testEmail,
      password: "securePassword123",
      name: "Integration Fan",
    });
    expect(created.user.role).toBe("fan");

    await expect(
      auth.signup({
        email: testEmail,
        password: "anotherPassword123",
        name: "Duplicate",
      })
    ).rejects.toMatchObject({ statusCode: 409 });

    const logged = await auth.login({
      email: testEmail,
      password: "securePassword123",
    });
    expect(logged.user.id).toBe(created.user.id);
  });

  it("fans out across 2 WsHub instances via real Redis, enforces advisory lock, and shares live fan count", async () => {
    await prisma.match.create({
      data: {
        id: testMatchId,
        name: "Integration Match (Simulated)",
        tournament: "Test Series",
        teamA: "Team A",
        teamB: "Team B",
        teamAShort: "TMA",
        teamBShort: "TMB",
        oversPerInnings: 20,
        isSimulated: true,
        battingTeam: "Team A",
        bowlingTeam: "Team B",
        simulatorEnabled: true,
      },
    });

    const matchRepo = new PrismaMatchRepository(prisma);
    const busA = await RedisEventBus.create(REDIS_URL!);
    const busB = await RedisEventBus.create(REDIS_URL!);

    const serverA = http.createServer();
    const hubA = new WsHub(matchRepo, busA, { heartbeatIntervalMs: 60_000, fanRefreshIntervalMs: 60_000 });
    hubA.attach(serverA);

    const serverB = http.createServer();
    const hubB = new WsHub(matchRepo, busB, { heartbeatIntervalMs: 60_000, fanRefreshIntervalMs: 60_000 });
    hubB.attach(serverB);

    await Promise.all([
      new Promise<void>((r) => serverA.listen(0, r)),
      new Promise<void>((r) => serverB.listen(0, r)),
    ]);
    const portA = (serverA.address() as { port: number }).port;
    const portB = (serverB.address() as { port: number }).port;

    const wsA1 = new WebSocket(`ws://127.0.0.1:${portA}/ws?matchId=${testMatchId}&since=0`);
    const wsA2 = new WebSocket(`ws://127.0.0.1:${portA}/ws?matchId=${testMatchId}&since=0`);
    const wsB1 = new WebSocket(`ws://127.0.0.1:${portB}/ws?matchId=${testMatchId}&since=0`);

    const fan3A = waitForEvent(wsA1, (ev): ev is Extract<WsEvent, { type: "fans" }> => ev.type === "fans" && ev.count === 3, 5000);
    const fan3B = waitForEvent(wsB1, (ev): ev is Extract<WsEvent, { type: "fans" }> => ev.type === "fans" && ev.count === 3, 5000);

    await Promise.all([
      new Promise<void>((r) => wsA1.once("open", () => r())),
      new Promise<void>((r) => wsA2.once("open", () => r())),
      new Promise<void>((r) => wsB1.once("open", () => r())),
    ]);

    const [seenA, seenB] = await Promise.all([fan3A, fan3B]);
    expect(seenA.count).toBe(3);
    expect(seenB.count).toBe(3);

    const ballsA = collectBalls(wsA1);
    const ballsB = collectBalls(wsB1);

    // Concurrent ticks from two simulator instances against Postgres advisory lock: only 1 ball written!
    const simA = new MatchSimulator(matchRepo, busA, { matchId: testMatchId, random: () => 0.35, intervalMs: 2000 });
    const simB = new MatchSimulator(matchRepo, busB, { matchId: testMatchId, random: () => 0.35, intervalMs: 2000 });

    const [r1, r2] = await Promise.all([
      simA.tick({ force: false }),
      simB.tick({ force: false }),
    ]);
    const written = [r1, r2].filter((x) => x !== null);
    expect(written).toHaveLength(1);
    expect(written[0]!.seq).toBe(1);
    expect(written[0]!.over).toBe(OVER_START);

    await new Promise((r) => setTimeout(r, 300));
    expect(ballsA.map((b) => b.seq)).toEqual([1]);
    expect(ballsB.map((b) => b.seq)).toEqual([1]);

    // Disconnect wsA2 -> both remaining clients see cluster fan count drop to 2.
    const fan2B = waitForEvent(wsB1, (ev): ev is Extract<WsEvent, { type: "fans" }> => ev.type === "fans" && ev.count === 2, 5000);
    wsA2.close();
    expect((await fan2B).count).toBe(2);

    wsA1.close();
    wsB1.close();
    await Promise.all([hubA.close(serverA), hubB.close(serverB)]);
    await Promise.all([
      new Promise<void>((r) => serverA.close(() => r())),
      new Promise<void>((r) => serverB.close(() => r())),
    ]);
    await Promise.all([busA.close(), busB.close()]);
  });

  it("replays 1,200 persisted balls in batches without disconnecting or dropping any ball", async () => {
    const matchRepo = new PrismaMatchRepository(prisma);
    const bus = await RedisEventBus.create(REDIS_URL!);

    const rows = Array.from({ length: 1200 }, (_, i) => {
      const seq = i + 2; // continues after seq=1 above
      return {
        matchId: testMatchId,
        seq,
        cycle: 1,
        innings: 1,
        over: Math.floor(i / 6) + 1,
        ballNumber: (i % 6) + 1,
        batter: "A. Rao",
        nonStriker: "K. Verma",
        bowler: "R. Iyer",
        batterRuns: i % 5 === 0 ? 4 : 1,
        extraType: "NONE" as const,
        extraRuns: 0,
        isLegal: true,
        isWicket: false,
        dismissalType: null,
        strikerOut: true,
      };
    });
    await prisma.ball.createMany({ data: rows });

    const server = http.createServer();
    const hub = new WsHub(matchRepo, bus, {
      heartbeatIntervalMs: 60_000,
      maxBufferedBytes: 64 * 1024, // intentionally tight live limit to prove replay ignores it safely
      replayHighWaterBytes: 32 * 1024,
      replayDbPageSize: 300,
      replayBatchSize: 100,
    });
    hub.attach(server);
    await new Promise<void>((r) => server.listen(0, r));
    const port = (server.address() as { port: number }).port;

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=${testMatchId}&since=0`);
    const received: number[] = [];
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Only got ${received.length}/1201`)), 20_000);
      ws.on("message", (raw) => {
        const ev = JSON.parse(raw.toString()) as WsEvent;
        if (ev.type === "ball") {
          received.push(ev.seq);
          if (received.length === 1201) {
            clearTimeout(timer);
            resolve();
          }
        }
      });
      ws.on("close", (code) => {
        if (received.length < 1201) {
          clearTimeout(timer);
          reject(new Error(`Closed early with code=${code} after ${received.length}/1201 balls`));
        }
      });
    });

    expect(received).toHaveLength(1201);
    expect(received[0]).toBe(1);
    expect(received[1200]).toBe(1201);
    for (let i = 1; i < received.length; i++) {
      expect(received[i]).toBe(received[i - 1]! + 1);
    }

    ws.close();
    await hub.close(server);
    await new Promise<void>((r) => server.close(() => r()));
    await bus.close();
  }, 30_000);

  it("returns finite ms from Postgres getMsSinceLatestBall (Decimal regression) and blocks duplicate rapid ticks", async () => {
    const matchRepo = new PrismaMatchRepository(prisma);
    const bus = await RedisEventBus.create(REDIS_URL!);
    const sim1 = new MatchSimulator(matchRepo, bus, { matchId: testMatchId, intervalMs: 2000, random: () => 0.35 });
    const sim2 = new MatchSimulator(matchRepo, bus, { matchId: testMatchId, intervalMs: 2000, random: () => 0.35 });

    // Force one ball right now, then verify getMsSinceLatestBall returns a finite small number (not null!).
    const forced = await sim1.tick({ force: true });
    expect(forced).not.toBeNull();

    const ageCheck = await matchRepo.withMatchLock(testMatchId, (ctx) => ctx.getMsSinceLatestBall());
    expect(ageCheck.acquired).toBe(true);
    if (ageCheck.acquired) {
      expect(typeof ageCheck.result).toBe("number");
      expect(ageCheck.result).not.toBeNull();
      expect(ageCheck.result!).toBeGreaterThanOrEqual(0);
      expect(ageCheck.result!).toBeLessThan(1800);
    }

    // Immediate non-forced tick on second instance must skip because ageMs < 1800ms!
    const duplicate = await sim2.tick({ force: false });
    expect(duplicate).toBeNull();

    await bus.close();
  });

  it("backfills balls missed during a Redis disconnect without gaps or duplicates", async () => {
    const matchRepo = new PrismaMatchRepository(prisma);
    const bus = await RedisEventBus.create(REDIS_URL!);

    const server = http.createServer();
    const hub = new WsHub(matchRepo, bus, { heartbeatIntervalMs: 60_000 });
    hub.attach(server);
    await new Promise<void>((r) => server.listen(0, r));
    const port = (server.address() as { port: number }).port;

    const latestBefore = await matchRepo.getLatestBall(testMatchId);
    const startSeq = latestBefore!.seq;

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=${testMatchId}&since=${startSeq}`);
    const received: number[] = [];
    ws.on("message", (raw) => {
      const ev = JSON.parse(raw.toString()) as WsEvent;
      if (ev.type === "ball") received.push(ev.seq);
    });
    await new Promise<void>((r) => ws.once("open", () => r()));
    await new Promise((r) => setTimeout(r, 200));

    // Persist 3 balls directly to Postgres WITHOUT publishing to Redis (simulating outage).
    for (let i = 1; i <= 3; i++) {
      await prisma.ball.create({
        data: {
          matchId: testMatchId,
          seq: startSeq + i,
          cycle: 1,
          innings: 1,
          over: Math.floor((startSeq + i - 1) / 6) + 1,
          ballNumber: ((startSeq + i - 1) % 6) + 1,
          batter: "A. Rao",
          nonStriker: "K. Verma",
          bowler: "R. Iyer",
          batterRuns: 1,
          extraType: "NONE",
          extraRuns: 0,
          isLegal: true,
          isWicket: false,
          dismissalType: null,
          strikerOut: true,
        },
      });
    }

    // Trigger DB backfill (same path fired on Redis sub/pub ready after disconnect).
    await hub.backfillAllMatches();
    await new Promise((r) => setTimeout(r, 200));

    expect(received).toEqual([startSeq + 1, startSeq + 2, startSeq + 3]);

    // Triggering backfill again must emit zero duplicates.
    await hub.backfillAllMatches();
    await new Promise((r) => setTimeout(r, 200));
    expect(received).toEqual([startSeq + 1, startSeq + 2, startSeq + 3]);

    ws.close();
    await hub.close(server);
    await new Promise<void>((r) => server.close(() => r()));
    await bus.close();
  });
});
