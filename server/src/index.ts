import http from "node:http";
import { DEMO_MATCH_ID } from "@krikbuzz/shared";
import { createApp } from "./app.js";
import { loadConfig } from "./config/env.js";
import { disconnectPrisma, getPrisma } from "./db/prisma.js";
import { createEventBus } from "./realtime/event-bus.js";
import { WsHub } from "./realtime/ws-hub.js";
import { PrismaUserRepository } from "./services/auth/user.repository.js";
import { PrismaMatchRepository } from "./services/match/match.repository.js";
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

  const simulator = new MatchSimulator(matches, eventBus, {
    matchId: DEMO_MATCH_ID,
    intervalMs: config.SIMULATOR_INTERVAL_MS,
    onBallPersisted: ({ event }) => {
      console.log(
        `[sim:${config.PORT}] emitted match=${event.matchId} seq=${event.seq} cycle=${event.cycle} inn=${event.innings} ov=${event.over}.${event.ballNumber}`
      );
    },
  });

  const app = createApp({ config, users, matches, simulator });
  const server = http.createServer(app);
  const wsHub = new WsHub(matches, eventBus);
  wsHub.attach(server);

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
