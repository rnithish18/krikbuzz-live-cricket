import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import compression from "compression";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import type { PrismaClient } from "@prisma/client";
import type { AppConfig } from "./config/env.js";
import { createAuthMiddleware } from "./middleware/auth.middleware.js";
import { errorHandler } from "./middleware/error.middleware.js";
import type { EventBus } from "./realtime/event-bus.js";
import type { WsHub } from "./realtime/ws-hub.js";
import { createAdminRouter } from "./routes/admin.routes.js";
import { createAskRouter } from "./routes/ask.routes.js";
import { createAuthRouter } from "./routes/auth.routes.js";
import { createChatRouter } from "./routes/chat.routes.js";
import { createHealthRouter } from "./routes/health.routes.js";
import { createMatchRouter } from "./routes/match.routes.js";
import { createPlatformRouter } from "./routes/platform.routes.js";
import { createPredictionRouter } from "./routes/prediction.routes.js";
import { createPushRouter } from "./routes/push.routes.js";
import type { AskService } from "./services/ai/ask.service.js";
import type { LlmClient } from "./services/ai/llm.js";
import type { SummaryService } from "./services/ai/summary.service.js";
import { AuthService } from "./services/auth/auth.service.js";
import type { UserRepository } from "./services/auth/user.repository.js";
import type { PrismaChatRepository } from "./services/chat/chat.repository.js";
import type { ChatModerator } from "./services/chat/moderation.js";
import type { ChatRateLimiter } from "./services/chat/rate-limiter.js";
import type { MatchRepository } from "./services/match/match.repository.js";
import type { PredictionService } from "./services/predictions/prediction.service.js";
import type { PushService } from "./services/push/push.service.js";
import type { MatchSimulator } from "./services/simulator/simulator.service.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CLIENT_DIST = path.resolve(__dirname, "../../client/dist");

export interface AppDependencies {
  config: AppConfig;
  users: UserRepository;
  matches?: MatchRepository;
  simulator?: MatchSimulator;
  predictions?: PredictionService;
  chatRepo?: PrismaChatRepository;
  chatRateLimiter?: ChatRateLimiter;
  chatModerator?: ChatModerator;
  askService?: AskService;
  summaryService?: SummaryService;
  eventBus?: EventBus;
  wsHub?: WsHub;
  prisma?: PrismaClient;
  llm?: LlmClient;
  reactionLimiter?: ChatRateLimiter;
  pushService?: PushService;
  bcryptRounds?: number;
  clientDistDir?: string;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();
  // Configure proxy hop count so req.ip matches real client IP behind Render's reverse proxy
  // without trusting client-spoofed X-Forwarded-For prefixes.
  app.set("trust proxy", deps.config.TRUST_PROXY);

  const authService = new AuthService(deps.users, {
    jwtSecret: deps.config.JWT_SECRET,
    jwtExpiresIn: deps.config.JWT_EXPIRES_IN,
    bcryptRounds: deps.bcryptRounds,
  });

  const { requireAuth, requireRole } = createAuthMiddleware(
    authService,
    deps.users
  );

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
          fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
          imgSrc: ["'self'", "data:", "blob:"],
          connectSrc: ["'self'", "ws:", "wss:"],
          workerSrc: ["'self'", "blob:"],
          manifestSrc: ["'self'"],
        },
      },
    })
  );
  app.use(
    cors({
      origin: deps.config.CORS_ORIGIN.split(",").map((o) => o.trim()),
      credentials: true,
    })
  );
  app.use(compression());
  app.use(express.json({ limit: "64kb" }));

  app.use("/api", createHealthRouter());
  app.use("/api/auth", createAuthRouter(authService, requireAuth));
  if (deps.matches && deps.simulator) {
    app.use(
      "/api/matches",
      createMatchRouter(
        deps.matches,
        deps.simulator,
        requireAuth,
        requireRole("admin")
      )
    );
  }
  if (deps.predictions) {
    app.use(
      "/api/matches",
      createPredictionRouter(deps.predictions, requireAuth)
    );
  }
  if (
    deps.matches &&
    deps.chatRepo &&
    deps.chatRateLimiter &&
    deps.chatModerator &&
    deps.eventBus
  ) {
    app.use(
      "/api/matches",
      createChatRouter(
        deps.matches,
        deps.chatRepo,
        deps.chatRateLimiter,
        deps.chatModerator,
        deps.eventBus,
        requireAuth
      )
    );
  }
  if (deps.matches && deps.askService) {
    app.use(
      "/api/matches",
      createAskRouter(deps.matches, deps.askService, deps.summaryService)
    );
  }
  if (
    deps.prisma &&
    deps.matches &&
    deps.eventBus &&
    deps.wsHub &&
    deps.llm &&
    deps.reactionLimiter
  ) {
    app.use(
      "/api",
      createPlatformRouter({
        prisma: deps.prisma,
        matches: deps.matches,
        eventBus: deps.eventBus,
        wsHub: deps.wsHub,
        llm: deps.llm,
        llmTimeoutMs: deps.config.LLM_TIMEOUT_MS,
        reactionLimiter: deps.reactionLimiter,
        authService,
        requireAuth,
        requireAdmin: requireRole("admin"),
      })
    );
    app.use(
      "/api/admin",
      createAdminRouter({
        prisma: deps.prisma,
        matches: deps.matches,
        wsHub: deps.wsHub,
        llm: deps.llm,
        vapidConfigured: Boolean(
          deps.pushService?.enabled ??
            (deps.config.VAPID_PUBLIC_KEY?.trim() && deps.config.VAPID_PRIVATE_KEY?.trim())
        ),
        busMode: deps.eventBus.mode,
        simulatorEnabled: deps.config.SIMULATOR_ENABLED,
        requireAuth,
        requireAdmin: requireRole("admin"),
      })
    );
  }
  if (deps.pushService) {
    app.use("/api/push", createPushRouter(deps.pushService, authService));
  }

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  // Serve built client SPA from the same Render web service when client/dist exists.
  const clientDist = deps.clientDistDir ?? DEFAULT_CLIENT_DIST;
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist, { maxAge: "1h", index: "index.html" }));
    app.get(/^(?!\/api(?:\/|$)|\/ws(?:\/|$)).*/, (_req, res) => {
      res.sendFile(path.join(clientDist, "index.html"));
    });
  }

  app.use(errorHandler);
  return app;
}
