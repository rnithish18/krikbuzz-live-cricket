import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import type { AppConfig } from "./config/env.js";
import { createAuthMiddleware } from "./middleware/auth.middleware.js";
import { errorHandler } from "./middleware/error.middleware.js";
import { createAuthRouter } from "./routes/auth.routes.js";
import { createHealthRouter } from "./routes/health.routes.js";
import { createMatchRouter } from "./routes/match.routes.js";
import { AuthService } from "./services/auth/auth.service.js";
import type { UserRepository } from "./services/auth/user.repository.js";
import type { MatchRepository } from "./services/match/match.repository.js";
import type { MatchSimulator } from "./services/simulator/simulator.service.js";

export interface AppDependencies {
  config: AppConfig;
  users: UserRepository;
  matches?: MatchRepository;
  simulator?: MatchSimulator;
  bcryptRounds?: number;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();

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

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  app.use(errorHandler);
  return app;
}
