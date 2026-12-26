import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import type { AppConfig } from "./config/env.js";
import { createAuthMiddleware } from "./middleware/auth.middleware.js";
import { errorHandler } from "./middleware/error.middleware.js";
import type { EventBus } from "./realtime/event-bus.js";
import { createAskRouter } from "./routes/ask.routes.js";
import { createAuthRouter } from "./routes/auth.routes.js";
import { createChatRouter } from "./routes/chat.routes.js";
import { createHealthRouter } from "./routes/health.routes.js";
import { createMatchRouter } from "./routes/match.routes.js";
import { createPredictionRouter } from "./routes/prediction.routes.js";
import type { AskService } from "./services/ai/ask.service.js";
import type { SummaryService } from "./services/ai/summary.service.js";
import { AuthService } from "./services/auth/auth.service.js";
import type { UserRepository } from "./services/auth/user.repository.js";
import type { PrismaChatRepository } from "./services/chat/chat.repository.js";
import type { ChatModerator } from "./services/chat/moderation.js";
import type { ChatRateLimiter } from "./services/chat/rate-limiter.js";
import type { MatchRepository } from "./services/match/match.repository.js";
import type { PredictionService } from "./services/predictions/prediction.service.js";
import type { MatchSimulator } from "./services/simulator/simulator.service.js";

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
  bcryptRounds?: number;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();
  app.set("trust proxy", 1);

  const authService = new AuthService(deps.users, {
    jwtSecret: deps.config.JWT_SECRET,
    jwtExpiresIn: deps.config.JWT_EXPIRES_IN,
    bcryptRounds: deps.bcryptRounds,
  });

  const { requireAuth, requireRole } = createAuthMiddleware(
    authService,
    deps.users
  );

  app.use(helmet());
  app.use(
    cors({
      origin: deps.config.CORS_ORIGIN.split(",").map((o) => o.trim()),
      credentials: true,
    })
  );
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

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  app.use(errorHandler);
  return app;
}
