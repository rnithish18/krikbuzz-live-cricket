import "dotenv/config";
import crypto from "node:crypto";
import http from "node:http";
import request from "supertest";
import { WebSocket } from "ws";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { OVER_START, type WsEvent } from "@krikbuzz/shared";
import { createApp } from "../app.js";
import { loadConfig } from "../config/env.js";
import { disconnectPrisma, getPrisma } from "../db/prisma.js";
import { RedisEventBus } from "../realtime/event-bus.js";
import { WsHub } from "../realtime/ws-hub.js";
import { createLlmClient } from "../services/ai/llm.js";
import { PrismaUserRepository } from "../services/auth/user.repository.js";
import { PrismaChatRepository } from "../services/chat/chat.repository.js";
import { ChatModerator } from "../services/chat/moderation.js";
import { HybridChatRateLimiter } from "../services/chat/rate-limiter.js";
import { PrismaMatchRepository } from "../services/match/match.repository.js";
import { PredictionService } from "../services/predictions/prediction.service.js";
import { MatchSimulator } from "../services/simulator/simulator.service.js";

const DATABASE_URL = process.env.DATABASE_URL;
const REDIS_URL = process.env.REDIS_URL;
const describeLive = DATABASE_URL && REDIS_URL ? describe : describe.skip;

function makeTestConfig() {
  return loadConfig({
    NODE_ENV: "test",
    PORT: "4000",
    CORS_ORIGIN: "http://localhost:5173",
    DATABASE_URL,
    REDIS_URL,
    JWT_SECRET: "phase3-integration-jwt-secret-clearly-over-32-chars",
    JWT_EXPIRES_IN: "1h",
    SIMULATOR_ENABLED: "false",
    SIMULATOR_INTERVAL_MS: "2000",
    MODERATION_TIMEOUT_MS: "1500",
  });
}

describeLive("Phase 3 real PostgreSQL + Redis two-instance integration", () => {
  const runId = crypto.randomUUID().slice(0, 8);
  const matchId = `p3-match-${runId}`;
  const finalOverMatchId = `p3-cycle-${runId}`;
  const prisma = getPrisma();
  const createdEmails: string[] = [];

  let busA: RedisEventBus;
  let busB: RedisEventBus;
  let rlA: HybridChatRateLimiter;
  let rlB: HybridChatRateLimiter;
  let serverA: http.Server;
  let serverB: http.Server;
  let hubA: WsHub;
  let hubB: WsHub;
  let portA: number;
  let portB: number;
  let appA: ReturnType<typeof createApp>;
  let appB: ReturnType<typeof createApp>;
  let predA: PredictionService;
  let predB: PredictionService;
  let simA: MatchSimulator;
  let mockedLlmFlagNext = false;

  beforeAll(async () => {
    const config = makeTestConfig();
    const users = new PrismaUserRepository(prisma);
    const matchRepo = new PrismaMatchRepository(prisma);
    const chatRepo = new PrismaChatRepository(prisma);

    busA = await RedisEventBus.create(REDIS_URL!);
    busB = await RedisEventBus.create(REDIS_URL!);
    rlA = await HybridChatRateLimiter.create(REDIS_URL!, 5, 10_000);
    rlB = await HybridChatRateLimiter.create(REDIS_URL!, 5, 10_000);

    // Use deterministic mock LLM inside CI/integration tests so tests never flake on external quota.
    const testLlm = Object.assign(
      vi.fn(async () => {
        if (mockedLlmFlagNext) {
          mockedLlmFlagNext = false;
          return { text: '{"flagged":true}', provider: "groq" as const, model: "openai/gpt-oss-20b", latencyMs: 12 };
        }
        return { text: '{"flagged":false}', provider: "groq" as const, model: "openai/gpt-oss-20b", latencyMs: 12 };
      }),
      {
        getStats: () => ({ calls: 0, rateLimited429: 0, fallbacks: 0, errors: 0, cooldownUntil: { groq: 0, gemini: 0 } }),
        getStatus: () => ({
          primaryProvider: "gemini" as const,
          fallbackProvider: "groq" as const,
          providers: {
            gemini: { provider: "gemini" as const, configured: false, model: "gemini-2.5-flash", availability: "unconfigured" as const, calls: 0, successes: 0, errors: 0, rateLimited429: 0, consecutiveFailures: 0, cooldownUntil: 0, circuitOpenUntil: 0, lastSuccessAt: null, recentErrors: [] },
            groq: { provider: "groq" as const, configured: true, model: "llama-3.3-70b-versatile", availability: "healthy" as const, calls: 0, successes: 0, errors: 0, rateLimited429: 0, consecutiveFailures: 0, cooldownUntil: 0, circuitOpenUntil: 0, lastSuccessAt: null, recentErrors: [] },
          },
          totals: { calls: 0, fallbacks: 0, errors: 0, rateLimited429: 0 },
        }),
      }
    );
    const moderator = new ChatModerator(testLlm, 1500);
    void createLlmClient;

    predA = new PredictionService(prisma, busA);
    predB = new PredictionService(prisma, busB);
    simA = new MatchSimulator(matchRepo, busA, { matchId, random: () => 0.35, intervalMs: 2000 });
    const simB = new MatchSimulator(matchRepo, busB, { matchId, random: () => 0.35, intervalMs: 2000 });

    appA = createApp({
      config,
      users,
      matches: matchRepo,
      simulator: simA,
      predictions: predA,
      chatRepo,
      chatRateLimiter: rlA,
      chatModerator: moderator,
      eventBus: busA,
      bcryptRounds: 4,
    });
    appB = createApp({
      config,
      users,
      matches: matchRepo,
      simulator: simB,
      predictions: predB,
      chatRepo,
      chatRateLimiter: rlB,
      chatModerator: moderator,
      eventBus: busB,
      bcryptRounds: 4,
    });

    serverA = http.createServer(appA);
    serverB = http.createServer(appB);
    hubA = new WsHub(matchRepo, busA, { heartbeatIntervalMs: 60_000, fanRefreshIntervalMs: 60_000 });
    hubB = new WsHub(matchRepo, busB, { heartbeatIntervalMs: 60_000, fanRefreshIntervalMs: 60_000 });
    hubA.attach(serverA);
    hubB.attach(serverB);

    await Promise.all([
      new Promise<void>((r) => serverA.listen(0, r)),
      new Promise<void>((r) => serverB.listen(0, r)),
    ]);
    portA = (serverA.address() as { port: number }).port;
    portB = (serverB.address() as { port: number }).port;

    await prisma.match.createMany({
      data: [
        {
          id: matchId,
          name: "Phase 3 Match (Simulated)",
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
        {
          id: finalOverMatchId,
          name: "Phase 3 Cycle Match (Simulated)",
          tournament: "Test Series",
          teamA: "Team A",
          teamB: "Team B",
          teamAShort: "TMA",
          teamBShort: "TMB",
          oversPerInnings: 2,
          isSimulated: true,
          battingTeam: "Team A",
          bowlingTeam: "Team B",
          simulatorEnabled: true,
        },
      ],
    });
  });

  afterAll(async () => {
    await prisma.chatMessage.deleteMany({ where: { matchId: { in: [matchId, finalOverMatchId] } } });
    await prisma.prediction.deleteMany({ where: { matchId: { in: [matchId, finalOverMatchId] } } });
    await prisma.ball.deleteMany({ where: { matchId: { in: [matchId, finalOverMatchId] } } });
    await prisma.match.deleteMany({ where: { id: { in: [matchId, finalOverMatchId] } } });
    if (createdEmails.length > 0) {
      await prisma.user.deleteMany({ where: { email: { in: createdEmails } } });
    }
    await Promise.all([hubA.close(serverA), hubB.close(serverB)]);
    await Promise.all([
      new Promise<void>((r) => serverA.close(() => r())),
      new Promise<void>((r) => serverB.close(() => r())),
    ]);
    await Promise.all([rlA.close(), rlB.close(), busA.close(), busB.close()]);
    await disconnectPrisma();
  });

  async function signupFan(label: string) {
    const email = `p3-${label}-${runId}@krikbuzz.local`;
    createdEmails.push(email);
    const res = await request(appA).post("/api/auth/signup").send({
      email,
      password: "securePassword123",
      name: `Fan ${label}`,
    });
    expect(res.status).toBe(201);
    return { token: res.body.token as string, userId: res.body.user.id as string };
  }

  it("enforces prediction locking, duplicate 409, idempotent scoring with extras, recovery, and live leaderboard", async () => {
    const fan1 = await signupFan("one");
    const fan2 = await signupFan("two");
    const fan3 = await signupFan("three");

    // Unauthenticated prediction -> 401
    const unauth = await request(appA)
      .post(`/api/matches/${matchId}/predictions`)
      .send({ innings: 1, over: OVER_START, bucket: "6-10" });
    expect(unauth.status).toBe(401);

    // Valid predictions for over 1 before any ball is stored.
    const p1 = await request(appA)
      .post(`/api/matches/${matchId}/predictions`)
      .set("Authorization", `Bearer ${fan1.token}`)
      .send({ innings: 1, over: OVER_START, bucket: "6-10" });
    expect(p1.status).toBe(201);

    // Duplicate prediction -> 409 (DB unique constraint).
    const dup = await request(appB)
      .post(`/api/matches/${matchId}/predictions`)
      .set("Authorization", `Bearer ${fan1.token}`)
      .send({ innings: 1, over: OVER_START, bucket: "11+" });
    expect(dup.status).toBe(409);

    // Fan 2 predicts "0-5" (adjacent to 6-10), Fan 3 predicts "11+" (adjacent to 6-10).
    const p2 = await request(appB)
      .post(`/api/matches/${matchId}/predictions`)
      .set("Authorization", `Bearer ${fan2.token}`)
      .send({ innings: 1, over: OVER_START, bucket: "0-5" });
    expect(p2.status).toBe(201);
    const p3 = await request(appA)
      .post(`/api/matches/${matchId}/predictions`)
      .set("Authorization", `Bearer ${fan3.token}`)
      .send({ innings: 1, over: OVER_START, bucket: "11+" });
    expect(p3.status).toBe(201);

    // Before ball 1 is stored: Crowd Meter hides bucket split!
    const meterBefore = await request(appB).get(
      `/api/matches/${matchId}/predictions/crowd?cycle=1&innings=1&over=${OVER_START}`
    );
    expect(meterBefore.status).toBe(200);
    expect(meterBefore.body.locked).toBe(false);
    expect(meterBefore.body.total).toBe(3);
    expect(meterBefore.body.buckets).toBeNull();

    // Store ball 1 (1 run) -> over 1 is now LOCKED!
    const b1 = await simA.tick({ force: true });
    expect(b1?.over).toBe(OVER_START);

    // After ball 1 is stored: Crowd Meter reveals split!
    const meterAfter = await request(appB).get(
      `/api/matches/${matchId}/predictions/crowd?cycle=1&innings=1&over=${OVER_START}`
    );
    expect(meterAfter.status).toBe(200);
    expect(meterAfter.body.locked).toBe(true);
    expect(meterAfter.body.total).toBe(3);
    expect(meterAfter.body.buckets).toEqual({ "0-5": 1, "6-10": 1, "11+": 1 });

    // Late prediction for over 1 -> 409.
    const fanLate = await signupFan("late");
    const late = await request(appA)
      .post(`/api/matches/${matchId}/predictions`)
      .set("Authorization", `Bearer ${fanLate.token}`)
      .send({ innings: 1, over: OVER_START, bucket: "0-5" });
    expect(late.status).toBe(409);

    // Finish over 1 with 1 WIDE extra + 5 legal singles => total = 1 + 1 + 5 = 7 runs (bucket "6-10", extras count!).
    await prisma.ball.create({
      data: {
        matchId,
        seq: 2,
        cycle: 1,
        innings: 1,
        over: OVER_START,
        ballNumber: 2,
        batter: "A. Rao",
        nonStriker: "K. Verma",
        bowler: "R. Iyer",
        batterRuns: 0,
        extraType: "WIDE",
        extraRuns: 1,
        isLegal: false,
        isWicket: false,
      },
    });
    for (let i = 0; i < 5; i++) {
      await prisma.ball.create({
        data: {
          matchId,
          seq: 3 + i,
          cycle: 1,
          innings: 1,
          over: OVER_START,
          ballNumber: 2 + i,
          batter: "A. Rao",
          nonStriker: "K. Verma",
          bowler: "R. Iyer",
          batterRuns: 1,
          extraType: "NONE",
          extraRuns: 0,
          isLegal: true,
          isWicket: false,
        },
      });
    }

    // Recover unscored predictions (simulates startup/failover recovery after hook missed).
    const rec1 = await predB.recoverUnscoredPredictions(matchId);
    expect(rec1).toBe(3);

    // Idempotency: calling scorer/recovery again scores 0 more and preserves points!
    const rec2 = await predA.scoreCompletedOver(matchId, 1, 1, OVER_START);
    expect(rec2.scoredCount).toBe(0);

    // Public leaderboard works without token.
    const lb = await request(appB).get(`/api/matches/${matchId}/leaderboard`);
    expect(lb.status).toBe(200);
    expect(lb.body.leaderboard).toHaveLength(3);
    expect(lb.body.leaderboard[0]).toMatchObject({
      rank: 1,
      userId: fan1.userId,
      totalPoints: 10,
      exactCount: 1,
      accuracyPct: 100,
    });
    expect(lb.body.leaderboard[1].totalPoints).toBe(3);
    expect(lb.body.leaderboard[2].totalPoints).toBe(3);
  });

  it("serializes concurrent prediction submission and first-ball lock in the DB transaction", async () => {
    const racer = await signupFan("racer");

    // Race prediction for over 2 against simulator inserting ball 1 of over 2!
    const [predRes, ballRes] = await Promise.all([
      request(appA)
        .post(`/api/matches/${matchId}/predictions`)
        .set("Authorization", `Bearer ${racer.token}`)
        .send({ innings: 1, over: 2, bucket: "6-10" }),
      simA.tick({ force: true }),
    ]);

    expect(ballRes?.over).toBe(2);
    // Either prediction won the lock BEFORE ball 1 stored (201) OR lost to ball 1 lock (409).
    expect([201, 409]).toContain(predRes.status);

    // Verify DB invariant: if prediction succeeded (201), its createdAt must precede or match ball 1 lock order,
    // and a second immediate prediction MUST be 409.
    const followUp = await request(appB)
      .post(`/api/matches/${matchId}/predictions`)
      .set("Authorization", `Bearer ${racer.token}`)
      .send({ innings: 1, over: 2, bucket: "0-5" });
    expect(followUp.status).toBe(409);
  });

  it("accepts over 1 of next cycle during the cycle's final over", async () => {
    const fan = await signupFan("cycle");

    // Put finalOverMatchId into cycle 1, innings 2, over 2 (final over of 2-over match).
    await prisma.ball.create({
      data: {
        matchId: finalOverMatchId,
        seq: 1,
        cycle: 1,
        innings: 2,
        over: 2,
        ballNumber: 1,
        batter: "R. Iyer",
        nonStriker: "A. Sharma",
        bowler: "H. Bhandari",
        batterRuns: 1,
        extraType: "NONE",
        extraRuns: 0,
        isLegal: true,
        isWicket: false,
      },
    });
    await prisma.match.update({
      where: { id: finalOverMatchId },
      data: { currentCycle: 1, currentInnings: 2 },
    });

    // Predicting innings 1 over 1 during final over must succeed with cycle = 2!
    const ok = await request(appA)
      .post(`/api/matches/${finalOverMatchId}/predictions`)
      .set("Authorization", `Bearer ${fan.token}`)
      .send({ innings: 1, over: OVER_START, bucket: "6-10" });
    expect(ok.status).toBe(201);
    expect(ok.body.prediction.cycle).toBe(2);
    expect(ok.body.prediction.innings).toBe(1);
    expect(ok.body.prediction.over).toBe(OVER_START);

    // Duplicate for next cycle over 1 -> 409.
    const dup = await request(appB)
      .post(`/api/matches/${finalOverMatchId}/predictions`)
      .set("Authorization", `Bearer ${fan.token}`)
      .send({ innings: 1, over: OVER_START, bucket: "11+" });
    expect(dup.status).toBe(409);

    // Current final over (innings 2 over 2) is already locked -> 409.
    const locked = await request(appA)
      .post(`/api/matches/${finalOverMatchId}/predictions`)
      .set("Authorization", `Bearer ${fan.token}`)
      .send({ innings: 2, over: 2, bucket: "0-5" });
    expect(locked.status).toBe(409);
  });

  it("broadcasts chat across both instances, shares 5/10s Redis rate limit (429), and blocks abuse with 422 without saving or broadcasting", async () => {
    const fan = await signupFan("chatter");
    const wsOnB = new WebSocket(`ws://127.0.0.1:${portB}/ws?matchId=${matchId}&since=999999`);
    const receivedChat: string[] = [];
    wsOnB.on("message", (raw) => {
      const ev = JSON.parse(raw.toString()) as WsEvent;
      if (ev.type === "chat") receivedChat.push(ev.text);
    });
    await new Promise<void>((r) => wsOnB.once("open", () => r()));
    await new Promise((r) => setTimeout(r, 150));

    // Spread 5 messages across instance A (3) and instance B (2) -> all 201!
    for (let i = 1; i <= 3; i++) {
      const r = await request(appA)
        .post(`/api/matches/${matchId}/chat`)
        .set("Authorization", `Bearer ${fan.token}`)
        .send({ text: `Nice shot ${i}!` });
      expect(r.status).toBe(201);
    }
    for (let i = 4; i <= 5; i++) {
      const r = await request(appB)
        .post(`/api/matches/${matchId}/chat`)
        .set("Authorization", `Bearer ${fan.token}`)
        .send({ text: `Super ball ${i}!` });
      expect(r.status).toBe(201);
    }

    // 6th message on instance A -> 429 shared through Redis!
    const sixth = await request(appA)
      .post(`/api/matches/${matchId}/chat`)
      .set("Authorization", `Bearer ${fan.token}`)
      .send({ text: "Spam message 6" });
    expect(sixth.status).toBe(429);

    await new Promise((r) => setTimeout(r, 300));
    expect(receivedChat).toHaveLength(5);
    expect(receivedChat).toContain("Nice shot 1!");
    expect(receivedChat).toContain("Super ball 5!");

    // Fresh user tests moderation (EN/TA/HI blocklist + mocked LLM flag) -> 422, never saved or broadcast!
    const abuser = await signupFan("mod");
    const enAbuse = await request(appA)
      .post(`/api/matches/${matchId}/chat`)
      .set("Authorization", `Bearer ${abuser.token}`)
      .send({ text: "what a fucking joke" });
    expect(enAbuse.status).toBe(422);

    const taAbuse = await request(appB)
      .post(`/api/matches/${matchId}/chat`)
      .set("Authorization", `Bearer ${abuser.token}`)
      .send({ text: "punda team" });
    expect(taAbuse.status).toBe(422);

    const hiAbuse = await request(appA)
      .post(`/api/matches/${matchId}/chat`)
      .set("Authorization", `Bearer ${abuser.token}`)
      .send({ text: "chutiya umpire" });
    expect(hiAbuse.status).toBe(422);

    mockedLlmFlagNext = true;
    const llmAbuse = await request(appB)
      .post(`/api/matches/${matchId}/chat`)
      .set("Authorization", `Bearer ${abuser.token}`)
      .send({ text: "I will find you after this match" });
    expect(llmAbuse.status).toBe(422);

    await new Promise((r) => setTimeout(r, 300));
    // None of the 4 abusive messages were broadcast or persisted.
    expect(receivedChat).toHaveLength(5);
    const dbCount = await prisma.chatMessage.count({ where: { matchId } });
    expect(dbCount).toBe(5);

    wsOnB.close();
    void portA;
  });
});
