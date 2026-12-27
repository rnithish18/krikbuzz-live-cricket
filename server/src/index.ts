import http from "node:http";
import { DEMO_MATCH_ID } from "@krikbuzz/shared";
import { createApp } from "./app.js";
import { loadConfig } from "./config/env.js";
import { disconnectPrisma, getPrisma } from "./db/prisma.js";
import { createEventBus } from "./realtime/event-bus.js";
import { WsHub } from "./realtime/ws-hub.js";
import { AskService } from "./services/ai/ask.service.js";
import { CommentaryService } from "./services/ai/commentary.service.js";
import { createLlmClient } from "./services/ai/llm.js";
import { SummaryService } from "./services/ai/summary.service.js";
import { PrismaUserRepository } from "./services/auth/user.repository.js";
import { PrismaChatRepository } from "./services/chat/chat.repository.js";
import { ChatModerator } from "./services/chat/moderation.js";
import { HybridChatRateLimiter } from "./services/chat/rate-limiter.js";
import { PrismaMatchRepository } from "./services/match/match.repository.js";
import { PredictionService } from "./services/predictions/prediction.service.js";
import { PushService } from "./services/push/push.service.js";
import { MatchSimulator } from "./services/simulator/simulator.service.js";

async function main() {
  const config = loadConfig();
  if (!config.DATABASE_URL) {
    throw new Error("DATABASE_URL must be configured to start the server.");
  }

  const prisma = getPrisma();
  const users = new PrismaUserRepository(prisma);
  const matches = new PrismaMatchRepository(prisma);
  const eventBus = await createEventBus(config.REDIS_URL, config.NODE_ENV);
  const wsHub = new WsHub(matches, eventBus);

  const llm = createLlmClient({
    primaryProvider: config.AI_PRIMARY_PROVIDER,
    fallbackProvider: config.AI_FALLBACK_PROVIDER,
    groqApiKey: config.GROQ_API_KEY,
    groqModel: config.GROQ_MODEL,
    geminiApiKey: config.GEMINI_API_KEY,
    geminiModel: config.GEMINI_MODEL,
  });

  const predictions = new PredictionService(prisma, eventBus);
  const pushService = new PushService(prisma, {
    publicKey: config.VAPID_PUBLIC_KEY,
    privateKey: config.VAPID_PRIVATE_KEY,
    subject: config.VAPID_SUBJECT,
  });
  const chatRepo = new PrismaChatRepository(prisma);
  const chatRateLimiter = await HybridChatRateLimiter.create(config.REDIS_URL, 5, 10_000);
  const askLlmLimiter = await HybridChatRateLimiter.create(config.REDIS_URL, 10, 60_000);
  const reactionLimiter = await HybridChatRateLimiter.create(config.REDIS_URL, 12, 10_000);
  const chatModerator = new ChatModerator(llm, config.MODERATION_TIMEOUT_MS);

  const commentaryService = new CommentaryService(
    prisma,
    eventBus,
    llm,
    config.LLM_TIMEOUT_MS,
    (matchId) => wsHub.hasConnectedFans(matchId)
  );
  const askService = new AskService(matches, llm, askLlmLimiter, config.LLM_TIMEOUT_MS);
  const summaryService = new SummaryService(prisma, llm, config.LLM_TIMEOUT_MS);

  const simulator = new MatchSimulator(matches, eventBus, {
    matchId: DEMO_MATCH_ID,
    intervalMs: config.SIMULATOR_INTERVAL_MS,
    onBallPersisted: async ({
      ball,
      event,
      overCompleted,
      inningsCompleted,
      cycleCompleted,
      completedCycleBalls,
    }) => {
      console.log(
        `[sim:${config.PORT}] emitted match=${event.matchId} seq=${event.seq} cycle=${event.cycle} inn=${event.innings} ov=${event.over}.${event.ballNumber}`
      );
      // Leader-only async tasks (never delay live ball publishing).
      void commentaryService.onLeaderBall(ball);
      if (overCompleted) {
        await predictions.scoreCompletedOver(ball.matchId, ball.cycle, ball.innings, ball.over);
      }
      if (inningsCompleted && completedCycleBalls.length > 0) {
        void summaryService
          .generateInningsSummary(ball.matchId, ball.cycle, ball.innings, completedCycleBalls)
          .catch((err) => console.error("[summary] failed:", err));
      }
      if (event.isWicket) {
        void pushService
          .dispatch({
            kind: "wicket",
            matchId: event.matchId,
            cycle: event.cycle,
            innings: event.innings,
            title: "KRIKBUZZ LIVE · WICKET",
            body: `${event.batter} out off ${event.bowler} (${event.over}.${event.ballNumber})`,
            tag: `kb-wkt-${event.matchId}`,
          })
          .catch(() => {});
      }
      if (inningsCompleted) {
        void pushService
          .dispatch({
            kind: "innings_end",
            matchId: event.matchId,
            cycle: event.cycle,
            innings: event.innings,
            title: "KRIKBUZZ LIVE · Innings Complete",
            body: `Innings ${event.innings} finished in Cycle ${event.cycle}.`,
            tag: `kb-inn-${event.cycle}-${event.innings}`,
          })
          .catch(() => {});
      }
      if (cycleCompleted) {
        void pushService
          .dispatch({
            kind: "match_end",
            matchId: event.matchId,
            cycle: event.cycle,
            innings: event.innings,
            title: "KRIKBUZZ LIVE · Match Complete",
            body: `Cycle ${event.cycle} finished — next cycle starts now.`,
            tag: `kb-cycle-${event.cycle}`,
          })
          .catch(() => {});
      }
      if (inningsCompleted || cycleCompleted || ball.ballNumber === 1) {
        await predictions.recoverUnscoredPredictions(ball.matchId);
      }
    },
  });

  const app = createApp({
    config,
    users,
    matches,
    simulator,
    predictions,
    chatRepo,
    chatRateLimiter,
    chatModerator,
    askService,
    summaryService,
    eventBus,
    wsHub,
    prisma,
    llm,
    reactionLimiter,
    pushService,
  });
  const server = http.createServer(app);
  wsHub.attach(server);

  const recovered = await predictions.recoverUnscoredPredictions(DEMO_MATCH_ID);
  if (recovered > 0) {
    console.log(`[predictions] Resolved ${recovered} pending predictions on startup.`);
  }

  server.listen(config.PORT, () => {
    console.log(
      `[server] KRIKBUZZ LIVE listening on http://localhost:${config.PORT} (bus=${eventBus.mode})`
    );
    if (config.SIMULATOR_ENABLED) {
      simulator.start();
      console.log(
        `[simulator] Running for match "${DEMO_MATCH_ID}" every ${config.SIMULATOR_INTERVAL_MS}ms`
      );
    }
  });

  const shutdown = async () => {
    console.log("[server] Shutting down...");
    simulator.stop();
    await wsHub.close(server);
    await Promise.all([
      chatRateLimiter.close(),
      askLlmLimiter.close(),
      reactionLimiter.close(),
    ]);
    await eventBus.close();
    server.close(async () => {
      await disconnectPrisma();
      process.exit(0);
    });
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[server] Fatal startup error:", err);
  process.exit(1);
});
