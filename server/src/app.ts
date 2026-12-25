import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import type { AppConfig } from "./config/env.js";
import { createAuthMiddleware } from "./middleware/auth.middleware.js";
import { errorHandler } from "./middleware/error.middleware.js";
import { createAuthRouter } from "./routes/auth.routes.js";
import { createHealthRouter } from "./routes/health.routes.js";
import { AuthService } from "./services/auth/auth.service.js";
import type { UserRepository } from "./services/auth/user.repository.js";

export interface AppDependencies {
  config: AppConfig;
  users: UserRepository;
  bcryptRounds?: number;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();

  const authService = new AuthService(deps.users, {
    jwtSecret: deps.config.JWT_SECRET,
    jwtExpiresIn: deps.config.JWT_EXPIRES_IN,
    bcryptRounds: deps.bcryptRounds,
  });

  const { requireAuth } = createAuthMiddleware(authService, deps.users);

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

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  app.use(errorHandler);
  return app;
}
