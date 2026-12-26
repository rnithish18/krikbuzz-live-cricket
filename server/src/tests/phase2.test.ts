import crypto from "node:crypto";
import http from "node:http";
import request from "supertest";
import { WebSocket } from "ws";
import { describe, expect, it } from "vitest";
import {
  OVER_START,
  reduce,
  type BallRecord,
  type BallWsEvent,
  type WsEvent,
} from "@krikbuzz/shared";
import { createApp } from "../app.js";
import { loadConfig } from "../config/env.js";
import {
  InMemoryEventBus,
  type EventBus,
  type EventHandler,
} from "../realtime/event-bus.js";
import { WsHub } from "../realtime/ws-hub.js";
import {
  DuplicateEmailError,
  type CreateUserData,
  type StoredUser,
  type UserRepository,
} from "../services/auth/user.repository.js";
import { MatchSimulator } from "../services/simulator/simulator.service.js";
import {
  InMemoryMatchRepository,
  makeDemoMatch,
} from "./helpers/in-memory-match.repo.js";

class InMemoryUserRepository implements UserRepository {
  private readonly byId = new Map<string, StoredUser>();
  async findByEmail(email: string) {
    return [...this.byId.values()].find((u) => u.email === email) ?? null;
  }
  async findById(id: string) {
    return this.byId.get(id) ?? null;
  }
  async create(data: CreateUserData) {
    if (await this.findByEmail(data.email)) throw new DuplicateEmailError();
    const user: StoredUser = {
      id: crypto.randomUUID(),
      ...data,
      createdAt: new Date(),
    };
    this.byId.set(user.id, user);
    return user;
  }
  setRole(id: string, role: "fan" | "admin") {
    const u = this.byId.get(id);
    if (u) u.role = role;
  }
}

/**
 * Simulates Redis Pub/Sub between two separate server instances (each has its own EventBus handle).
 */
class SharedBroker {
  private readonly subs = new Map<string, Set<EventHandler>>();
  createInstanceBus(): EventBus {
    const localSubs = new Map<EventHandler, () => void>();
    return {
      mode: "memory",
      publish: async (matchId, event) => {
        const set = this.subs.get(matchId);
        if (!set) return;
        for (const h of [...set]) h(event);
      },
      subscribe: (matchId, handler) => {
        let set = this.subs.get(matchId);
        if (!set) {
          set = new Set();
          this.subs.set(matchId, set);
        }
        set.add(handler);
        const unsub = () => {
          set?.delete(handler);
        };
        localSubs.set(handler, unsub);
        return unsub;
      },
      isConnected: () => true,
      onReconnect: () => () => {},
      onDisconnect: () => () => {},
      reportFanCount: async () => null,
      removeFanInstance: async () => {},
      close: async () => {
        for (const unsub of localSubs.values()) unsub();
        localSubs.clear();
      },
    };
  }
}

function makeConfig() {
  return loadConfig({
    NODE_ENV: "test",
    PORT: "4000",
    CORS_ORIGIN: "http://localhost:5173",
    JWT_SECRET: "test-jwt-secret-that-is-clearly-over-32-chars",
    JWT_EXPIRES_IN: "1h",
    SIMULATOR_ENABLED: "false",
    SIMULATOR_INTERVAL_MS: "2000",
  });
}

function makeBall(overrides: Partial<BallRecord> & { seq: number }): BallRecord {
  return {
    matchId: "demo",
    cycle: 1,
    innings: 1,
    over: OVER_START,
    ballNumber: 1,
    batter: "A. Rao",
    nonStriker: "K. Verma",
    bowler: "R. Iyer",
    batterRuns: 0,
    extraType: "NONE",
    extraRuns: 0,
    isWicket: false,
    dismissalType: null,
    strikerOut: true,
    timestamp: new Date().toISOString(),
    ...overrides,
  };
}

function waitForBalls(ws: WebSocket, count: number, timeoutMs = 3000): Promise<BallWsEvent[]> {
  return new Promise((resolve, reject) => {
    const balls: BallWsEvent[] = [];
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for ${count} balls, got ${balls.length}`));
    }, timeoutMs);

    ws.on("message", (data) => {
      const msg = JSON.parse(data.toString()) as WsEvent;
      if (msg.type === "ball") {
        balls.push(msg);
        if (balls.length >= count) {
          clearTimeout(timer);
          resolve(balls);
        }
      }
    });
    ws.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

describe("Shared reduce(balls) scorecard", () => {
  it("handles zero legal balls with run rate 0", () => {
    const empty = reduce([]);
    expect(empty.runRate).toBe(0);
    expect(empty.oversDisplay).toBe("0.0");

    const onlyWide = reduce([makeBall({ seq: 1, extraType: "WIDE", extraRuns: 1 })]);
    expect(onlyWide.totalRuns).toBe(1);
    expect(onlyWide.legalBalls).toBe(0);
    expect(onlyWide.runRate).toBe(0);
    expect(onlyWide.oversDisplay).toBe("0.0");
  });

  it("applies wides, no-balls, byes, leg-byes, run-outs, and run rate rules exactly", () => {
    const balls: BallRecord[] = [
      // Legal dot
      makeBall({ seq: 1, ballNumber: 1, batterRuns: 0 }),
      // Wide (1 extra, NOT legal, NOT batter ball faced)
      makeBall({ seq: 2, ballNumber: 2, extraType: "WIDE", extraRuns: 1 }),
      // No-ball + 4 off bat (5 total, NOT legal, 4 batter runs, 1 ball faced)
      makeBall({ seq: 3, ballNumber: 2, extraType: "NO_BALL", extraRuns: 1, batterRuns: 4 }),
      // Bye (2 extras, LEGAL, NOT batter runs, NOT bowler runs)
      makeBall({ seq: 4, ballNumber: 2, extraType: "BYE", extraRuns: 2, batterRuns: 0 }),
      // Leg bye (1 extra, LEGAL, NOT batter runs, NOT bowler runs)
      makeBall({ seq: 5, ballNumber: 3, extraType: "LEG_BYE", extraRuns: 1 }),
      // Run out (LEGAL, wicket counts for team, NOT bowler wicket)
      makeBall({ seq: 6, ballNumber: 4, isWicket: true, dismissalType: "RUN_OUT", strikerOut: true }),
      // Caught (LEGAL, wicket counts for team AND bowler)
      makeBall({ seq: 7, ballNumber: 5, batter: "D. Nair", isWicket: true, dismissalType: "CAUGHT" }),
      // Six (LEGAL)
      makeBall({ seq: 8, ballNumber: 6, batter: "S. Kulkarni", batterRuns: 6 }),
    ];

    // Feed unsorted to verify reduce sorts by seq.
    const card = reduce([...balls].reverse());
    const inn = card.current!;

    expect(card.totalRuns).toBe(15); // 0 + 1 + 5 + 2 + 1 + 0 + 0 + 6
    expect(inn.legalBalls).toBe(6);
    expect(inn.oversDisplay).toBe("1.0");
    expect(inn.wickets).toBe(2);
    expect(inn.extras).toEqual({ total: 5, wides: 1, noBalls: 1, byes: 2, legByes: 1 });

    const rao = inn.batters.find((b) => b.name === "A. Rao")!;
    // Rao credited ONLY 4 (no-ball off bat), NOT the bye or leg-bye extras
    expect(rao.runs).toBe(4);
    expect(rao.balls).toBe(5); // dot, no-ball, bye, leg-bye, run-out (excludes wide)
    expect(rao.isOut).toBe(true);
    expect(rao.dismissalType).toBe("RUN_OUT");

    const iyer = inn.bowlers.find((bw) => bw.name === "R. Iyer")!;
    expect(iyer.wickets).toBe(1); // caught only, NOT run out
    expect(iyer.legalBalls).toBe(6);
    expect(iyer.oversDisplay).toBe("1.0");
    expect(iyer.runsConceded).toBe(1 + 5 + 6); // wide(1) + no-ball(4+1) + six(6); excludes byes/leg-byes

    expect(card.runRate).toBeCloseTo(15, 5);
  });

  it("never credits batter runs on a BYE/LEG_BYE even if input carries non-zero batterRuns", () => {
    const card = reduce([
      makeBall({ seq: 1, extraType: "BYE", extraRuns: 1, batterRuns: 3 }),
    ]);
    const batter = card.current!.batters.find((b) => b.name === "A. Rao")!;
    expect(batter.runs).toBe(0);
    expect(batter.balls).toBe(1);
  });
});

describe("Simulator, balls API, and admin simulate RBAC", () => {
  it("loops across cycles without resetting seq and keeps overs starting at OVER_START", async () => {
    const repo = new InMemoryMatchRepository([
      makeDemoMatch({ oversPerInnings: 1 }),
    ]);
    const bus = new InMemoryEventBus();
    // Deterministic RNG returning 0.35 -> always 1 run (so 6 balls per innings, 12 per cycle).
    const sim = new MatchSimulator(repo, bus, {
      random: () => 0.35,
      intervalMs: 2000,
    });

    const events: BallWsEvent[] = [];
    for (let i = 0; i < 15; i++) {
      const ev = await sim.tick({ force: true });
      expect(ev).not.toBeNull();
      events.push(ev!);
    }

    // seq monotonically 1..15 with zero resets
    expect(events.map((e) => e.seq)).toEqual(
      Array.from({ length: 15 }, (_, idx) => idx + 1)
    );
    // Balls 1..6: cycle 1 inn 1 over 1
    expect(events[0]!.cycle).toBe(1);
    expect(events[0]!.innings).toBe(1);
    expect(events[0]!.over).toBe(OVER_START);
    // Balls 7..12: cycle 1 inn 2 over 1 (chase finishes on ball 12: target 7, ball 12 = 6? No, 1*6 = 6 < 7)
    expect(events[6]!.cycle).toBe(1);
    expect(events[6]!.innings).toBe(2);
    expect(events[6]!.over).toBe(OVER_START);
    // Balls 13..15: wrapped to cycle 2 inn 1 over 1, seq continues at 13!
    expect(events[12]!.cycle).toBe(2);
    expect(events[12]!.innings).toBe(1);
    expect(events[12]!.over).toBe(OVER_START);
    expect(events[12]!.seq).toBe(13);
  });

  it("serves GET /api/matches, GET /api/matches/:id/balls?since=, and returns 403 for fan on simulate", async () => {
    const users = new InMemoryUserRepository();
    const repo = new InMemoryMatchRepository();
    const bus = new InMemoryEventBus();
    const sim = new MatchSimulator(repo, bus, { random: () => 0.8 }); // always FOUR
    const app = createApp({ config: makeConfig(), users, matches: repo, simulator: sim, bcryptRounds: 4 });

    // Seed 3 balls
    await sim.tick({ force: true });
    await sim.tick({ force: true });
    await sim.tick({ force: true });

    // Public endpoints work without token
    const matchesRes = await request(app).get("/api/matches");
    expect(matchesRes.status).toBe(200);
    expect(matchesRes.body.matches[0].id).toBe("demo");
    expect(matchesRes.body.matches[0].label).toBe("simulated");
    expect(matchesRes.body.matches[0].scorecard.totalRuns).toBe(12);

    const ballsRes = await request(app).get("/api/matches/demo/balls?since=1");
    expect(ballsRes.status).toBe(200);
    expect(ballsRes.body.balls.map((b: BallRecord) => b.seq)).toEqual([2, 3]);

    const missingRes = await request(app).get("/api/matches/nope/balls?since=0");
    expect(missingRes.status).toBe(404);

    // Unauthenticated simulate -> 401
    const unauthSim = await request(app).post("/api/matches/demo/simulate");
    expect(unauthSim.status).toBe(401);

    // Fan simulate -> 403
    const signup = await request(app).post("/api/auth/signup").send({
      email: "fan@example.com",
      password: "securePassword123",
      name: "Fan",
    });
    const fanToken: string = signup.body.token;
    const fanSim = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${fanToken}`);
    expect(fanSim.status).toBe(403);

    // Promote user in DB -> admin simulate succeeds -> 200
    users.setRole(signup.body.user.id, "admin");
    const adminSim = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${fanToken}`)
      .send({ action: "step" });
    expect(adminSim.status).toBe(200);
    expect(adminSim.body.ball.seq).toBe(4);
  });
});

describe("WebSocket /ws replay, dedup, and 2-instance fan-out", () => {
  it("buffers live balls during replay and delivers ascending without gaps or duplicates", async () => {
    const repo = new InMemoryMatchRepository();
    const bus = new InMemoryEventBus();
    const sim = new MatchSimulator(repo, bus, { random: () => 0.35 });

    // Pre-store balls 1..3
    for (let i = 0; i < 3; i++) await sim.tick({ force: true });

    const server = http.createServer();
    const hub = new WsHub(repo, bus, { heartbeatIntervalMs: 60_000 });
    hub.attach(server);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;

    // During DB replay query, emit balls 4 and 5 (race condition simulation!).
    let triggered = false;
    repo.beforeGetBallsSinceHook = async () => {
      if (!triggered) {
        triggered = true;
        await sim.tick({ force: true });
        await sim.tick({ force: true });
      }
    };

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=1`);
    const receivedPromise = waitForBalls(ws, 4);
    const received = await receivedPromise;

    // Should receive EXACTLY 2, 3, 4, 5 in order with NO duplicate 4 or 5 and NO missing ball.
    expect(received.map((b) => b.seq)).toEqual([2, 3, 4, 5]);
    expect(received.every((b) => b.type === "ball")).toBe(true);

    ws.close();
    await hub.close(server);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("fans out balls across 2 separate WsHub instances via shared broker within 1 second", async () => {
    const broker = new SharedBroker();
    const busA = broker.createInstanceBus();
    const busB = broker.createInstanceBus();
    const sharedRepo = new InMemoryMatchRepository();
    const simA = new MatchSimulator(sharedRepo, busA, { random: () => 0.35 });

    const serverA = http.createServer();
    const hubA = new WsHub(sharedRepo, busA, { heartbeatIntervalMs: 60_000 });
    hubA.attach(serverA);

    const serverB = http.createServer();
    const hubB = new WsHub(sharedRepo, busB, { heartbeatIntervalMs: 60_000 });
    hubB.attach(serverB);

    await Promise.all([
      new Promise<void>((r) => serverA.listen(0, r)),
      new Promise<void>((r) => serverB.listen(0, r)),
    ]);

    const portA = (serverA.address() as { port: number }).port;
    const portB = (serverB.address() as { port: number }).port;

    const wsA = new WebSocket(`ws://127.0.0.1:${portA}/ws?matchId=demo&since=0`);
    const wsB = new WebSocket(`ws://127.0.0.1:${portB}/ws?matchId=demo&since=0`);
    await Promise.all([
      new Promise<void>((r) => wsA.once("open", () => r())),
      new Promise<void>((r) => wsB.once("open", () => r())),
    ]);

    const start = performance.now();
    const pA = waitForBalls(wsA, 3);
    const pB = waitForBalls(wsB, 3);
    await simA.tick({ force: true });
    await simA.tick({ force: true });
    await simA.tick({ force: true });
    const [ballsA, ballsB] = await Promise.all([pA, pB]);
    const elapsedMs = performance.now() - start;

    expect(ballsA.map((b) => b.seq)).toEqual([1, 2, 3]);
    expect(ballsB.map((b) => b.seq)).toEqual([1, 2, 3]);
    expect(elapsedMs).toBeLessThan(1000);

    wsA.close();
    wsB.close();
    await Promise.all([hubA.close(serverA), hubB.close(serverB)]);
    await Promise.all([
      new Promise<void>((r) => serverA.close(() => r())),
      new Promise<void>((r) => serverB.close(() => r())),
    ]);
    await Promise.all([busA.close(), busB.close()]);
  });

  it("enforces single-writer advisory lock across two simulator instances", async () => {
    const repo = new InMemoryMatchRepository();
    const bus = new InMemoryEventBus();
    const sim1 = new MatchSimulator(repo, bus, { random: () => 0.35, intervalMs: 2000 });
    const sim2 = new MatchSimulator(repo, bus, { random: () => 0.35, intervalMs: 2000 });

    const [res1, res2] = await Promise.all([
      sim1.tick({ force: false }),
      sim2.tick({ force: false }),
    ]);

    const emitted = [res1, res2].filter((r) => r !== null);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]!.seq).toBe(1);
  });
});
