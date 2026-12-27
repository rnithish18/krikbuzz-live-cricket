import http from "node:http";
import { describe, expect, it } from "vitest";
import WebSocket from "ws";
import { InMemoryEventBus } from "../realtime/event-bus.js";
import { WsHub } from "../realtime/ws-hub.js";
import type { MatchRepository } from "../services/match/match.repository.js";

function makeFakeRepo(): MatchRepository {
  return {
    async getMatch(id: string) {
      if (id !== "demo") return null;
      return {
        id: "demo",
        name: "Apex Strikers vs Metro Titans",
        tournament: "Krikbuzz T20 Simulated Series",
        teamA: "Apex Strikers",
        teamB: "Metro Titans",
        teamAShort: "APX",
        teamBShort: "MTT",
        oversPerInnings: 20,
        isSimulated: true,
        status: "LIVE",
        currentCycle: 1,
        currentInnings: 1,
        battingTeam: "Apex Strikers",
        bowlingTeam: "Metro Titans",
        simulatorEnabled: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    },
    async listMatches() {
      return [];
    },
    async getBallsSince() {
      return [];
    },
    async getBallsSincePage() {
      return [];
    },
    async getBallsForCycle() {
      return [];
    },
    async getLastSeq() {
      return 0;
    },
    async persistNextBall() {
      throw new Error("not used");
    },
    async setSimulatorEnabled() {},
    async ensureDemoMatch() {},
  } as unknown as MatchRepository;
}

function waitForOpen(ws: WebSocket): Promise<void> {
  return new Promise((res, rej) => {
    ws.once("open", () => res());
    ws.once("error", rej);
  });
}

describe("Phase 3 WebSocket ephemeral typing indicators", () => {
  it("broadcasts sanitized typing events, rate-limits bursts, and drops oversized frames", async () => {
    const server = http.createServer();
    const bus = new InMemoryEventBus();
    const hub = new WsHub(makeFakeRepo(), bus, { heartbeatIntervalMs: 60_000 });
    hub.attach(server);
    await new Promise<void>((res) => server.listen(0, "127.0.0.1", res));
    const addr = server.address() as { port: number };
    const url = `ws://127.0.0.1:${addr.port}/ws?matchId=demo&since=0`;

    const c1 = new WebSocket(url);
    const c2 = new WebSocket(url);
    await Promise.all([waitForOpen(c1), waitForOpen(c2)]);

    const received: Array<Record<string, unknown>> = [];
    c2.on("message", (data) => {
      const msg = JSON.parse(String(data)) as Record<string, unknown>;
      if (msg.type === "typing") received.push(msg);
    });

    // Give subscription barrier a tick
    await new Promise((r) => setTimeout(r, 40));

    // 1. Oversized frame (>1KB) must be ignored
    c1.send(JSON.stringify({ type: "typing", userId: "u1", userName: "A".repeat(1200), isTyping: true }));
    // 2. Valid typing with angle brackets stripped
    c1.send(JSON.stringify({ type: "typing", userId: "u1<bad>", userName: "<b>Riya</b>", isTyping: true }));
    // 3. Immediate duplicate within 1.2s must be rate-limited
    c1.send(JSON.stringify({ type: "typing", userId: "u1", userName: "Riya", isTyping: true }));
    // 4. Stop-typing event must still propagate cleanly
    c1.send(JSON.stringify({ type: "typing", userId: "u1", userName: "Riya", isTyping: false }));

    await new Promise((r) => setTimeout(r, 120));

    expect(received).toHaveLength(2);
    expect(received[0]?.userName).toBe("bRiya/b");
    expect(received[0]?.userId).toBe("u1bad");
    expect(received[0]?.isTyping).toBe(true);
    expect(typeof received[0]?.expiresAt).toBe("number");
    expect(received[1]?.isTyping).toBe(false);

    c1.close();
    c2.close();
    await hub.close(server);
    await new Promise<void>((res) => server.close(() => res()));
  });
});
