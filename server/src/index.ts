import http from "node:http";
import { DEMO_MATCH_ID } from "@krikbuzz/shared";
import { createApp } from "./app.js";
import { loadConfig } from "./config/env.js";
import { disconnectPrisma, getPrisma } from "./db/prisma.js";
import { createEventBus } from "./realtime/event-bus.js";
import { WsHub } from "./realtime/ws-hub.js";
import { createLlmClient } from "./services/ai/llm.js";
import { PrismaUserRepository } from "./services/auth/user.repository.js";
import { PrismaChatRepository } from "./services/chat/chat.repository.js";
import { ChatModerator } from "./services/chat/moderation.js";
import { HybridChatRateLimiter } from "./services/chat/rate-limiter.js";
import { PrismaMatchRepository } from "./services/match/match.repository.js";
import { PredictionService } from "./services/predictions/prediction.service.js";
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
  const llm = createLlmClient({
    groqApiKey: config.GROQ_API_KEY,
    groqModel: config.GROQ_MODEL,
    geminiApiKey: config.GEMINI_API_KEY,
    geminiModel: config.GEMINI_MODEL,
  });

  const predictions = new PredictionService(prisma, eventBus);
  const chatRepo = new PrismaChatRepository(prisma);
  const chatRateLimiter = await HybridChatRateLimiter.create(config.REDIS_URL, 5, 10_000);
  const chatModerator = new ChatModerator(llm, config.MODERATION_TIMEOUT_MS);

  const simulator = new MatchSimulator(matches, eventBus, {
    matchId: DEMO_MATCH_ID,
    intervalMs: config.SIMULATOR_INTERVAL_MS,
    onBallPersisted: async ({ ball, event, overCompleted, inningsCompleted, cycleCompleted }) => {
      console.log(
        `[sim:${config.PORT}] emitted match=${event.matchId} seq=${event.seq} cycle=${event.cycle} inn=${event.innings} ov=${event.over}.${event.ballNumber}`
      );
      if (overCompleted) {
        await predictions.scoreCompletedOver(ball.matchId, ball.cycle, ball.innings, ball.over);
      }
      if (inningsCompleted || cycleCompleted || ball.ballNumber === 1) {
        // Safety sweep: recover any completed over left unscored by a crashed instance.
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
    eventBus,
  });
  const server = http.createServer(app);
  const wsHub = new WsHub(matches, eventBus);
  wsHub.attach(server);

  // Recover any unscored predictions from completed overs before serving traffic.
  const recovered = await predictions.recoverUnscoredPredictions(DEMO_MATCH_ID);
  if (recovered > 0) {
    console.log(`[predictions] Recovered ${recovered} unscored predictions on startup.`);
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
    await chatRateLimiter.close();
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
