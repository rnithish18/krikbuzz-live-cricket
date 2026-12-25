import http from "node:http";
import { createApp } from "./app.js";
import { loadConfig } from "./config/env.js";
import { disconnectPrisma, getPrisma } from "./db/prisma.js";
import { PrismaUserRepository } from "./services/auth/user.repository.js";

async function main() {
  const config = loadConfig();
  if (!config.DATABASE_URL) {
    throw new Error("DATABASE_URL must be configured to start the server.");
  }

  const prisma = getPrisma();
  const users = new PrismaUserRepository(prisma);
  const app = createApp({ config, users });

  const server = http.createServer(app);
  server.listen(config.PORT, () => {
    console.log(`[server] KRIKBUZZ LIVE listening on http://localhost:${config.PORT}`);
  });

  const shutdown = async () => {
    console.log("[server] Shutting down...");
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
