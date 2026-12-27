import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { errorHandler } from "../middleware/error.middleware.js";
import { createPushRouter } from "../routes/push.routes.js";
import { AuthService } from "../services/auth/auth.service.js";
import { PushService } from "../services/push/push.service.js";

function makeFakePrisma() {
  const rows = new Map<string, { id: string; endpoint: string; p256dh: string; auth: string; userId: string | null; notifyWickets: boolean; notifyInnings: boolean; notifyMatch: boolean; lastSentAt: Date | null; createdAt: Date }>();
  let idSeq = 1;
  return {
    rows,
    pushSubscription: {
      upsert: vi.fn(async ({ where, create, update }) => {
        const existing = rows.get(where.endpoint);
        if (existing) {
          const next = { ...existing, ...update };
          rows.set(where.endpoint, next);
          return next;
        }
        const row = {
          id: `sub-${idSeq++}`,
          ...create,
          lastSentAt: null,
          createdAt: new Date(),
        };
        rows.set(where.endpoint, row);
        return row;
      }),
      findMany: vi.fn(async ({ where }) =>
        [...rows.values()].filter((r) => {
          if (where.notifyWickets !== undefined && r.notifyWickets !== where.notifyWickets) return false;
          if (where.notifyInnings !== undefined && r.notifyInnings !== where.notifyInnings) return false;
          if (where.notifyMatch !== undefined && r.notifyMatch !== where.notifyMatch) return false;
          return true;
        })
      ),
      update: vi.fn(async ({ where, data }) => {
        for (const [k, v] of rows) {
          if (v.id === where.id) {
            rows.set(k, { ...v, ...data });
            return rows.get(k);
          }
        }
        return null;
      }),
      deleteMany: vi.fn(async ({ where }) => {
        let count = 0;
        for (const [k, v] of [...rows.entries()]) {
          if (
            (where.id !== undefined && v.id === where.id) ||
            (where.endpoint !== undefined && v.endpoint === where.endpoint)
          ) {
            rows.delete(k);
            count += 1;
          }
        }
        return { count };
      }),
      count: vi.fn(async () => rows.size),
    },
  } as unknown as PrismaClient & { rows: typeof rows };
}

describe("Phase 5 server-side Web Push service & routes", () => {
  it("reports disabled cleanly without VAPID keys and never throws", async () => {
    const prisma = makeFakePrisma();
    const svc = new PushService(prisma);
    expect(svc.enabled).toBe(false);
    expect(svc.publicKey).toBeNull();

    const res = await svc.dispatch({
      kind: "wicket",
      matchId: "demo",
      cycle: 1,
      innings: 1,
      title: "W",
      body: "Out",
      tag: "w",
    });
    expect(res).toEqual({ sent: 0, cleaned: 0, skipped: true });
  });

  it("prevents duplicate pushes, cleans expired 410 subscriptions, and validates endpoints", async () => {
    const prisma = makeFakePrisma();
    const sender = vi.fn(async (sub: { endpoint: string }) => {
      if (sub.endpoint.includes("expired")) {
        const err = new Error("Gone") as Error & { statusCode: number };
        err.statusCode = 410;
        throw err;
      }
      return {};
    });

    const svc = new PushService(prisma, {
      publicKey: "PUB_TEST_KEY",
      wicketCooldownMs: 60_000,
      senderFn: sender,
    });
    const auth = new AuthService(
      {
        findByEmail: async () => null,
        findById: async () => null,
        create: async () => {
          throw new Error("unused");
        },
      },
      { jwtSecret: "phase5-test-jwt-secret-that-is-32-plus-chars", jwtExpiresIn: "1d" }
    );

    const app = express();
    app.use(express.json());
    app.use("/api/push", createPushRouter(svc, auth));
    app.use(errorHandler);

    // Rejects insecure non-localhost http endpoint
    const bad = await request(app).post("/api/push/subscribe").send({
      endpoint: "http://evil.example.com/push",
      keys: { p256dh: "valid-p256dh-key-1234", auth: "valid-auth" },
    });
    expect(bad.status).toBe(400);

    // Subscribes valid & expired endpoints
    const ok1 = await request(app).post("/api/push/subscribe").send({
      endpoint: "https://push.example.com/active",
      keys: { p256dh: "valid-p256dh-key-1234", auth: "valid-auth" },
    });
    const ok2 = await request(app).post("/api/push/subscribe").send({
      endpoint: "https://push.example.com/expired",
      keys: { p256dh: "valid-p256dh-key-5678", auth: "valid-auth" },
    });
    expect(ok1.status).toBe(201);
    expect(ok2.status).toBe(201);
    expect(await svc.countSubscriptions()).toBe(2);

    const pub = await request(app).get("/api/push/public-key");
    expect(pub.body).toEqual({ enabled: true, publicKey: "PUB_TEST_KEY" });

    // First wicket dispatch sends to 1 and cleans up the 410 expired sub
    const d1 = await svc.dispatch({
      kind: "wicket",
      matchId: "demo",
      cycle: 1,
      innings: 1,
      title: "WICKET",
      body: "A. Rao out",
      tag: "w",
    });
    expect(d1).toEqual({ sent: 1, cleaned: 1, skipped: false });
    expect(await svc.countSubscriptions()).toBe(1);

    // Immediate duplicate wicket within cooldown is skipped
    const d2 = await svc.dispatch({
      kind: "wicket",
      matchId: "demo",
      cycle: 1,
      innings: 1,
      title: "WICKET",
      body: "K. Verma out",
      tag: "w",
    });
    expect(d2.skipped).toBe(true);

    // Unsubscribe works cleanly
    const del = await request(app)
      .delete("/api/push/subscribe")
      .send({ endpoint: "https://push.example.com/active" });
    expect(del.status).toBe(200);
    expect(del.body.removed).toBe(1);
    expect(await svc.countSubscriptions()).toBe(0);
  });
});
