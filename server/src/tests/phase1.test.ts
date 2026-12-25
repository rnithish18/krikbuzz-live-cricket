import crypto from "node:crypto";
import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { loadConfig } from "../config/env.js";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import { AuthService } from "../services/auth/auth.service.js";
import {
  DuplicateEmailError,
  type CreateUserData,
  type StoredUser,
  type UserRepository,
} from "../services/auth/user.repository.js";

class InMemoryUserRepository implements UserRepository {
  private readonly byId = new Map<string, StoredUser>();

  async findByEmail(email: string): Promise<StoredUser | null> {
    for (const user of this.byId.values()) {
      if (user.email === email) return user;
    }
    return null;
  }

  async findById(id: string): Promise<StoredUser | null> {
    return this.byId.get(id) ?? null;
  }

  async create(data: CreateUserData): Promise<StoredUser> {
    const existing = await this.findByEmail(data.email);
    if (existing) throw new DuplicateEmailError();
    const user: StoredUser = {
      id: crypto.randomUUID(),
      email: data.email,
      name: data.name,
      passwordHash: data.passwordHash,
      role: data.role,
      createdAt: new Date(),
    };
    this.byId.set(user.id, user);
    return user;
  }

  setRole(id: string, role: "fan" | "admin"): void {
    const existing = this.byId.get(id);
    if (existing) existing.role = role;
  }

  delete(id: string): void {
    this.byId.delete(id);
  }
}

function makeTestEnv() {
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

describe("Phase 1 contract tests", () => {
  it("GET /api/health returns { status: 'ok' }", async () => {
    const users = new InMemoryUserRepository();
    const app = createApp({ config: makeTestEnv(), users, bcryptRounds: 4 });

    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("POST /api/auth/signup creates a fan and ignores client-supplied role", async () => {
    const users = new InMemoryUserRepository();
    const app = createApp({ config: makeTestEnv(), users, bcryptRounds: 4 });

    const res = await request(app).post("/api/auth/signup").send({
      email: "  Fan@Example.COM ",
      password: "securePassword123",
      name: "Cricket Fan",
      role: "admin",
    });

    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe("string");
    expect(res.body.user.email).toBe("fan@example.com");
    expect(res.body.user.name).toBe("Cricket Fan");
    expect(res.body.user.role).toBe("fan");
    expect(res.body.user.passwordHash).toBeUndefined();
  });

  it("POST /api/auth/signup rejects duplicate email with 409 and invalid payload with 400", async () => {
    const users = new InMemoryUserRepository();
    const app = createApp({ config: makeTestEnv(), users, bcryptRounds: 4 });

    const bad = await request(app).post("/api/auth/signup").send({
      email: "not-an-email",
      password: "short",
      name: "",
    });
    expect(bad.status).toBe(400);

    const first = await request(app).post("/api/auth/signup").send({
      email: "fan@example.com",
      password: "securePassword123",
      name: "Fan One",
    });
    expect(first.status).toBe(201);

    const dup = await request(app).post("/api/auth/signup").send({
      email: "FAN@example.com",
      password: "anotherPassword123",
      name: "Fan Two",
    });
    expect(dup.status).toBe(409);
  });

  it("POST /api/auth/login succeeds with valid credentials and returns 401 otherwise", async () => {
    const users = new InMemoryUserRepository();
    const app = createApp({ config: makeTestEnv(), users, bcryptRounds: 4 });

    await request(app).post("/api/auth/signup").send({
      email: "fan@example.com",
      password: "securePassword123",
      name: "Cricket Fan",
    });

    const ok = await request(app).post("/api/auth/login").send({
      email: "fan@example.com",
      password: "securePassword123",
    });
    expect(ok.status).toBe(200);
    expect(typeof ok.body.token).toBe("string");
    expect(ok.body.user.role).toBe("fan");
    expect(ok.body.user.passwordHash).toBeUndefined();

    const wrongPwd = await request(app).post("/api/auth/login").send({
      email: "fan@example.com",
      password: "wrongPassword",
    });
    expect(wrongPwd.status).toBe(401);

    const unknown = await request(app).post("/api/auth/login").send({
      email: "nobody@example.com",
      password: "securePassword123",
    });
    expect(unknown.status).toBe(401);
  });

  it("Bearer middleware verifies user and role from DB on every request", async () => {
    const users = new InMemoryUserRepository();
    const config = makeTestEnv();
    const app = createApp({ config, users, bcryptRounds: 4 });

    const signup = await request(app).post("/api/auth/signup").send({
      email: "fan@example.com",
      password: "securePassword123",
      name: "Cricket Fan",
    });
    const token: string = signup.body.token;
    const userId: string = signup.body.user.id;

    const noToken = await request(app).get("/api/auth/me");
    expect(noToken.status).toBe(401);

    const badToken = await request(app)
      .get("/api/auth/me")
      .set("Authorization", "Bearer not-a-real-jwt");
    expect(badToken.status).toBe(401);

    const asFan = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${token}`);
    expect(asFan.status).toBe(200);
    expect(asFan.body.user.role).toBe("fan");

    // Promote user in DB without re-issuing token: role updates immediately.
    users.setRole(userId, "admin");
    const asAdmin = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${token}`);
    expect(asAdmin.status).toBe(200);
    expect(asAdmin.body.user.role).toBe("admin");

    // Verify requireRole enforces 403 for fan and 200 for admin.
    const adminApp = express();
    const authService = new AuthService(users, {
      jwtSecret: config.JWT_SECRET,
      jwtExpiresIn: config.JWT_EXPIRES_IN,
      bcryptRounds: 4,
    });
    const { requireAuth, requireRole } = createAuthMiddleware(authService, users);
    adminApp.post("/admin-only", requireAuth, requireRole("admin"), (_req, res) => {
      res.status(200).json({ ok: true });
    });

    const allowed = await request(adminApp)
      .post("/admin-only")
      .set("Authorization", `Bearer ${token}`);
    expect(allowed.status).toBe(200);

    users.setRole(userId, "fan");
    const denied = await request(adminApp)
      .post("/admin-only")
      .set("Authorization", `Bearer ${token}`);
    expect(denied.status).toBe(403);

    // Delete user in DB: existing JWT becomes invalid.
    users.delete(userId);
    const deleted = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${token}`);
    expect(deleted.status).toBe(401);
  });

  it("loadConfig rejects weak or missing JWT_SECRET", () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "development",
        JWT_SECRET: "too-short",
      })
    ).toThrow(/JWT_SECRET/);
  });
});
