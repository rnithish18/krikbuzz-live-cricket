import crypto from "node:crypto";
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import type { WsEvent } from "@krikbuzz/shared";
import {
  toBallWsEvent,
  type MatchRepository,
} from "../services/match/match.repository.js";
import type { EventBus } from "./event-bus.js";

export interface WsHubOptions {
  instanceId?: string;
  heartbeatIntervalMs?: number;
  fanRefreshIntervalMs?: number;
  maxBufferedBytes?: number;
  replayDbPageSize?: number;
  replayBatchSize?: number;
  replayHighWaterBytes?: number;
}

interface ClientState {
  ws: WebSocket;
  matchId: string;
  isAlive: boolean;
  replaying: boolean;
  lastReplayProgressAt: number;
  lastTypingAt: number;
  buffer: WsEvent[];
  maxSentSeq: number;
  unsubscribe: () => void;
}

const TYPING_MIN_INTERVAL_MS = 1_200;
const TYPING_TTL_MS = 3_500;
const MAX_INCOMING_WS_BYTES = 1_024;

function sanitizeDisplayName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F<>]/g, "").trim().slice(0, 32);
  return cleaned.length >= 1 ? cleaned : null;
}

function sanitizeClientId(raw: unknown): string {
  if (typeof raw !== "string") return "anon";
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  return cleaned.length > 0 ? cleaned : "anon";
}

const DEFAULT_HEARTBEAT_MS = 15_000;
const DEFAULT_FAN_REFRESH_MS = 10_000;
const DEFAULT_MAX_BUFFERED_BYTES = 1_048_576; // 1 MB live slow-consumer limit
const DEFAULT_REPLAY_DB_PAGE_SIZE = 500;
const DEFAULT_REPLAY_BATCH_SIZE = 250;
const DEFAULT_REPLAY_HIGH_WATER_BYTES = 256 * 1024; // 256 KB replay drain threshold
const REPLAY_DRAIN_TIMEOUT_MS = 30_000;
const REPLAY_PAGE_CACHE_TTL_MS = 2_000;
const REPLAY_PAGE_CACHE_MAX_ENTRIES = 64;

interface SerializedBallPage {
  items: Array<{ seq: number; json: string }>;
  expiresAt: number;
}

function parseSince(raw: string | null): number {
  if (!raw) return 0;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 0) return 0;
  return num;
}

function waitForSendFlush(ws: WebSocket, timeoutMs = REPLAY_DRAIN_TIMEOUT_MS): Promise<boolean> {
  return new Promise((resolve) => {
    if (ws.readyState !== WebSocket.OPEN) {
      resolve(false);
      return;
    }
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ws.off("close", onClose);
      ws.off("error", onClose);
      resolve(ok);
    };
    const onClose = () => finish(false);
    const timer = setTimeout(() => finish(false), timeoutMs);
    ws.once("close", onClose);
    ws.once("error", onClose);

    // Passing empty frame isn't valid; flush via raw callback on last send or poll bufferedAmount.
    const check = () => {
      if (ws.readyState !== WebSocket.OPEN) {
        finish(false);
        return;
      }
      if (ws.bufferedAmount <= DEFAULT_REPLAY_HIGH_WATER_BYTES) {
        finish(true);
        return;
      }
      setTimeout(check, 10);
    };
    check();
  });
}

function sendReplayMessage(
  ws: WebSocket,
  payload: string,
  highWaterBytes: number
): Promise<boolean> {
  if (ws.readyState !== WebSocket.OPEN) {
    return Promise.resolve(false);
  }
  if (ws.bufferedAmount < highWaterBytes) {
    return new Promise((resolve) => {
      ws.send(payload, (err) => {
        resolve(!err);
      });
    });
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ws.off("close", onClose);
      ws.off("error", onClose);
      resolve(ok);
    };
    const onClose = () => finish(false);
    const timer = setTimeout(() => finish(false), REPLAY_DRAIN_TIMEOUT_MS);
    ws.once("close", onClose);
    ws.once("error", onClose);

    ws.send(payload, (err) => {
      if (err) {
        finish(false);
        return;
      }
      if (ws.bufferedAmount <= highWaterBytes) {
        finish(true);
        return;
      }
      void waitForSendFlush(ws).then(finish);
    });
  });
}

export class WsHub {
  private readonly wss = new WebSocketServer({ noServer: true });
  private readonly clients = new Set<ClientState>();
  private readonly byMatch = new Map<string, Set<ClientState>>();
  private readonly matchBusUnsubs = new Map<string, () => void>();
  private readonly instanceId: string;
  private readonly heartbeatIntervalMs: number;
  private readonly fanRefreshIntervalMs: number;
  private readonly maxBufferedBytes: number;
  private readonly replayDbPageSize: number;
  private readonly replayBatchSize: number;
  private readonly replayHighWaterBytes: number;
  private readonly onUpgradeBound: (
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer
  ) => void;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private fanRefreshTimer: NodeJS.Timeout | null = null;
  private unsubReconnect: (() => void) | null = null;
  private backfilling = new Set<string>();
  private lastKnownClusterFans = new Map<string, number>();
  private replayPageCache = new Map<string, SerializedBallPage>();
  private replayPageInFlight = new Map<string, Promise<Array<{ seq: number; json: string }>>>();

  constructor(
    private readonly matchRepo: MatchRepository,
    private readonly eventBus: EventBus,
    options: WsHubOptions = {}
  ) {
    this.instanceId = options.instanceId ?? crypto.randomUUID();
    this.heartbeatIntervalMs =
      options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_MS;
    this.fanRefreshIntervalMs =
      options.fanRefreshIntervalMs ?? DEFAULT_FAN_REFRESH_MS;
    this.maxBufferedBytes =
      options.maxBufferedBytes ?? DEFAULT_MAX_BUFFERED_BYTES;
    this.replayDbPageSize =
      options.replayDbPageSize ?? DEFAULT_REPLAY_DB_PAGE_SIZE;
    this.replayBatchSize =
      options.replayBatchSize ?? DEFAULT_REPLAY_BATCH_SIZE;
    this.replayHighWaterBytes =
      options.replayHighWaterBytes ?? DEFAULT_REPLAY_HIGH_WATER_BYTES;
    this.onUpgradeBound = (req, socket, head) => {
      void this.handleUpgrade(req, socket, head);
    };
  }

  attach(server: Server): void {
    server.on("upgrade", this.onUpgradeBound);
    this.heartbeatTimer = setInterval(() => {
      this.runHeartbeat();
    }, this.heartbeatIntervalMs);
    this.heartbeatTimer.unref?.();

    this.fanRefreshTimer = setInterval(() => {
      for (const matchId of this.byMatch.keys()) {
        void this.publishFanCount(matchId);
      }
    }, this.fanRefreshIntervalMs);
    this.fanRefreshTimer.unref?.();

    this.unsubReconnect = this.eventBus.onReconnect(() => {
      void this.backfillAllMatches();
    });
  }

  getFanCount(matchId: string): number {
    return this.byMatch.get(matchId)?.size ?? 0;
  }

  hasConnectedFans(matchId: string): boolean {
    if (this.getFanCount(matchId) > 0) return true;
    return (this.lastKnownClusterFans.get(matchId) ?? 0) > 0;
  }

  private runHeartbeat(): void {
    const now = Date.now();
    for (const client of [...this.clients]) {
      if (client.ws.readyState !== WebSocket.OPEN) {
        this.cleanupClient(client);
        continue;
      }
      // Do NOT drop clients during active batched replay; wait for drain instead.
      if (client.replaying) {
        if (now - client.lastReplayProgressAt > REPLAY_DRAIN_TIMEOUT_MS * 2) {
          client.ws.terminate();
          this.cleanupClient(client);
        }
        continue;
      }
      if (!client.isAlive) {
        client.ws.terminate();
        this.cleanupClient(client);
        continue;
      }
      if (client.ws.bufferedAmount > this.maxBufferedBytes) {
        client.ws.terminate();
        this.cleanupClient(client);
        continue;
      }
      client.isAlive = false;
      client.ws.ping();
    }
  }

  private async handleUpgrade(
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer
  ): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== "/ws") {
      return;
    }

    const matchId = url.searchParams.get("matchId")?.trim();
    const since = parseSince(url.searchParams.get("since"));

    if (!matchId) {
      socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
      socket.destroy();
      return;
    }

    try {
      const match = await this.matchRepo.getMatch(matchId);
      if (!match) {
        socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
        socket.destroy();
        return;
      }
    } catch (err) {
      console.error("[ws] match lookup error:", err);
      socket.write("HTTP/1.1 503 Service Unavailable\r\n\r\n");
      socket.destroy();
      return;
    }

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      void this.handleConnection(ws, matchId, since);
    });
  }

  private safeSendLive(
    client: ClientState,
    event: WsEvent,
    preSerialized?: string
  ): boolean {
    if (client.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    if (client.ws.bufferedAmount > this.maxBufferedBytes) {
      // Live slow-consumer backpressure drop (never triggered during replay).
      client.ws.terminate();
      this.cleanupClient(client);
      return false;
    }
    if (event.type === "ball") {
      if (event.seq <= client.maxSentSeq) {
        return true;
      }
      client.maxSentSeq = event.seq;
    } else if (event.type === "fans") {
      this.lastKnownClusterFans.set(event.matchId, event.count);
    }
    client.ws.send(preSerialized ?? JSON.stringify(event));
    return true;
  }

  private ensureMatchSubscription(matchId: string): void {
    if (this.matchBusUnsubs.has(matchId)) return;
    const unsub = this.eventBus.subscribe(matchId, (event) => {
      const group = this.byMatch.get(matchId);
      if (!group || group.size === 0) return;
      if (event.type === "fans") {
        this.lastKnownClusterFans.set(event.matchId, event.count);
      }
      // Serialize ONCE per event across all live clients subscribed to this match.
      const serialized = JSON.stringify(event);
      for (const c of [...group]) {
        if (c.replaying) {
          c.buffer.push(event);
        } else {
          this.safeSendLive(c, event, serialized);
        }
      }
    });
    this.matchBusUnsubs.set(matchId, unsub);
  }

  private async getSerializedReplayPage(
    matchId: string,
    afterSeq: number,
    limit: number
  ): Promise<Array<{ seq: number; json: string }>> {
    const key = `${matchId}:${afterSeq}:${limit}`;
    const now = Date.now();
    const cached = this.replayPageCache.get(key);
    if (cached && cached.expiresAt > now && cached.items.length === limit) {
      return cached.items;
    }

    const existing = this.replayPageInFlight.get(key);
    if (existing) return existing;

    const promise = (async () => {
      const page = await this.matchRepo.getBallsSincePage(matchId, afterSeq, limit);
      const items = page.map((ball) => ({
        seq: ball.seq,
        json: JSON.stringify(toBallWsEvent(ball)),
      }));
      // Only cache full immutable pages so the tail page always sees brand-new balls.
      if (items.length === limit) {
        if (this.replayPageCache.size >= REPLAY_PAGE_CACHE_MAX_ENTRIES) {
          const oldestKey = this.replayPageCache.keys().next().value;
          if (oldestKey !== undefined) this.replayPageCache.delete(oldestKey);
        }
        this.replayPageCache.set(key, {
          items,
          expiresAt: Date.now() + REPLAY_PAGE_CACHE_TTL_MS,
        });
      }
      return items;
    })();

    this.replayPageInFlight.set(key, promise);
    try {
      return await promise;
    } finally {
      this.replayPageInFlight.delete(key);
    }
  }

  private async replayMissedToClient(
    client: ClientState,
    matchId: string,
    afterSeq: number
  ): Promise<boolean> {
    let cursor = afterSeq;
    let sentInBatch = 0;

    while (true) {
      const page = await this.getSerializedReplayPage(
        matchId,
        cursor,
        this.replayDbPageSize
      );
      if (client.ws.readyState !== WebSocket.OPEN) {
        this.cleanupClient(client);
        return false;
      }
      if (page.length === 0) break;

      for (const item of page) {
        if (item.seq <= client.maxSentSeq) {
          cursor = item.seq;
          continue;
        }
        if (client.ws.readyState !== WebSocket.OPEN) {
          this.cleanupClient(client);
          return false;
        }
        // Only await kernel flush/drain when buffer crosses high-water mark.
        if (client.ws.bufferedAmount >= this.replayHighWaterBytes) {
          const ok = await sendReplayMessage(
            client.ws,
            item.json,
            this.replayHighWaterBytes
          );
          if (!ok) {
            this.cleanupClient(client);
            return false;
          }
        } else {
          client.ws.send(item.json);
        }
        client.maxSentSeq = item.seq;
        client.isAlive = true;
        client.lastReplayProgressAt = Date.now();
        cursor = item.seq;
        sentInBatch += 1;

        if (sentInBatch >= this.replayBatchSize) {
          sentInBatch = 0;
          await new Promise<void>((resolve) => setImmediate(resolve));
        }
      }

      if (page.length < this.replayDbPageSize) break;
    }

    return true;
  }

  private async drainClientBuffer(client: ClientState): Promise<boolean> {
    while (client.buffer.length > 0) {
      const queued = client.buffer;
      client.buffer = [];
      for (const event of queued) {
        if (event.type === "ball" && event.seq <= client.maxSentSeq) {
          continue;
        }
        const ok = await sendReplayMessage(
          client.ws,
          JSON.stringify(event),
          this.replayHighWaterBytes
        );
        if (!ok) {
          this.cleanupClient(client);
          return false;
        }
        if (event.type === "ball") {
          client.maxSentSeq = event.seq;
        } else if (event.type === "fans") {
          this.lastKnownClusterFans.set(event.matchId, event.count);
        }
        client.isAlive = true;
        client.lastReplayProgressAt = Date.now();
      }
    }
    return true;
  }

  private async handleConnection(
    ws: WebSocket,
    matchId: string,
    since: number
  ): Promise<void> {
    const client: ClientState = {
      ws,
      matchId,
      isAlive: true,
      replaying: true,
      lastReplayProgressAt: Date.now(),
      lastTypingAt: 0,
      buffer: [],
      maxSentSeq: since,
      unsubscribe: () => {},
    };

    // 1. Register client & shared match bus subscription BEFORE querying DB to prevent missed balls.
    this.clients.add(client);
    let set = this.byMatch.get(matchId);
    if (!set) {
      set = new Set();
      this.byMatch.set(matchId, set);
    }
    set.add(client);
    this.ensureMatchSubscription(matchId);

    ws.on("pong", () => {
      client.isAlive = true;
    });
    ws.on("message", (raw) => {
      void this.handleIncomingMessage(client, raw);
    });
    ws.on("close", () => this.cleanupClient(client));
    ws.on("error", () => this.cleanupClient(client));

    try {
      // Wait for Redis SUBSCRIBE ACK before querying DB or announcing fan count
      // so cold instances never lose events during the initial subscribe window.
      if (this.eventBus.waitForSubscription) {
        await this.eventBus.waitForSubscription(matchId);
      }
      if (ws.readyState !== WebSocket.OPEN) {
        this.cleanupClient(client);
        return;
      }

      // Announce updated fan count (cluster-wide when Redis is active).
      void this.publishFanCount(matchId);

      // 2 & 3. Paginated, drain-aware replay of ALL missed balls (no cap, no 1 MB drop).
      const replayed = await this.replayMissedToClient(client, matchId, since);
      if (!replayed) return;

      // 4. Drain buffered live events in order, deduplicating by seq.
      const drained = await this.drainClientBuffer(client);
      if (!drained) return;

      client.replaying = false;
      client.isAlive = true;

      // Send current known fan count right away to this newly live client.
      const count =
        this.lastKnownClusterFans.get(matchId) ?? this.getFanCount(matchId);
      this.safeSendLive(client, { type: "fans", matchId, count });
    } catch (err) {
      console.error("[ws] replay error:", err);
      ws.close(1011, "Replay failed");
      this.cleanupClient(client);
    }
  }

  /**
   * Called after Redis reconnects so any balls persisted during the outage are
   * backfilled from PostgreSQL to all live clients with zero gaps or duplicates.
   */
  async backfillAllMatches(): Promise<void> {
    const matchIds = [...this.byMatch.keys()];
    for (const matchId of matchIds) {
      await this.backfillMatch(matchId);
      await this.publishFanCount(matchId);
    }
  }

  async backfillMatch(matchId: string): Promise<void> {
    if (this.backfilling.has(matchId)) return;
    const group = this.byMatch.get(matchId);
    if (!group || group.size === 0) return;

    const liveClients = [...group].filter((c) => !c.replaying);
    if (liveClients.length === 0) return;

    this.backfilling.add(matchId);
    try {
      let minSeq = Infinity;
      for (const client of liveClients) {
        client.replaying = true;
        client.lastReplayProgressAt = Date.now();
        if (client.maxSentSeq < minSeq) minSeq = client.maxSentSeq;
      }

      if (!Number.isFinite(minSeq)) return;

      // Pull missed balls in bounded pages and fan out only balls newer than each client's maxSentSeq.
      let cursor = minSeq;
      while (true) {
        const page = await this.matchRepo.getBallsSincePage(
          matchId,
          cursor,
          this.replayDbPageSize
        );
        if (page.length === 0) break;

        for (const ball of page) {
          const payload = JSON.stringify(toBallWsEvent(ball));
          for (const client of liveClients) {
            if (
              !this.clients.has(client) ||
              client.ws.readyState !== WebSocket.OPEN
            ) {
              continue;
            }
            if (ball.seq <= client.maxSentSeq) continue;
            const ok = await sendReplayMessage(
              client.ws,
              payload,
              this.replayHighWaterBytes
            );
            if (!ok) {
              this.cleanupClient(client);
              continue;
            }
            client.maxSentSeq = ball.seq;
            client.isAlive = true;
            client.lastReplayProgressAt = Date.now();
          }
          cursor = ball.seq;
        }

        if (page.length < this.replayDbPageSize) break;
      }

      for (const client of liveClients) {
        if (!this.clients.has(client)) continue;
        const ok = await this.drainClientBuffer(client);
        if (ok) {
          client.replaying = false;
          client.isAlive = true;
        }
      }
    } catch (err) {
      console.error(`[ws] backfill error for match=${matchId}:`, err);
      for (const client of liveClients) {
        if (this.clients.has(client)) {
          client.replaying = false;
        }
      }
    } finally {
      this.backfilling.delete(matchId);
    }
  }

  private async handleIncomingMessage(
    client: ClientState,
    raw: unknown
  ): Promise<void> {
    if (client.ws.readyState !== WebSocket.OPEN) return;
    const text =
      typeof raw === "string"
        ? raw
        : Buffer.isBuffer(raw)
          ? raw.toString("utf8")
          : "";
    if (!text || text.length > MAX_INCOMING_WS_BYTES) return;

    let parsed: Record<string, unknown>;
    try {
      const json: unknown = JSON.parse(text);
      if (!json || typeof json !== "object") return;
      parsed = json as Record<string, unknown>;
    } catch {
      return;
    }

    // Ephemeral match-specific typing indicator (validated, rate-limited, never persisted to DB).
    if (parsed.type === "typing") {
      const now = Date.now();
      const isTyping = Boolean(parsed.isTyping);
      if (isTyping && now - client.lastTypingAt < TYPING_MIN_INTERVAL_MS) {
        return;
      }
      const userName = sanitizeDisplayName(parsed.userName);
      if (!userName) return;
      client.lastTypingAt = now;
      const event: WsEvent = {
        type: "typing",
        matchId: client.matchId,
        userId: sanitizeClientId(parsed.userId),
        userName,
        isTyping,
        expiresAt: now + TYPING_TTL_MS,
      };
      try {
        await this.eventBus.publish(client.matchId, event);
      } catch {
        // Non-fatal ephemeral signal; never disrupt match delivery.
      }
    }
  }

  private async publishFanCount(matchId: string): Promise<void> {
    const localCount = this.getFanCount(matchId);
    const clusterTotal = await this.eventBus.reportFanCount(
      matchId,
      this.instanceId,
      localCount
    );
    if (clusterTotal !== null) {
      this.lastKnownClusterFans.set(matchId, clusterTotal);
      return;
    }

    // Memory / Redis-temporarily-down fallback: broadcast local count only.
    this.lastKnownClusterFans.set(matchId, localCount);
    const group = this.byMatch.get(matchId);
    if (!group) return;
    const payload: WsEvent = { type: "fans", matchId, count: localCount };
    for (const client of [...group]) {
      if (!client.replaying && client.ws.readyState === WebSocket.OPEN) {
        this.safeSendLive(client, payload);
      }
    }
  }

  private cleanupClient(client: ClientState): void {
    if (!this.clients.has(client)) return;
    this.clients.delete(client);
    client.unsubscribe();
    const group = this.byMatch.get(client.matchId);
    if (group) {
      group.delete(client);
      if (group.size === 0) {
        this.byMatch.delete(client.matchId);
        const unsubMatch = this.matchBusUnsubs.get(client.matchId);
        if (unsubMatch) {
          unsubMatch();
          this.matchBusUnsubs.delete(client.matchId);
        }
      }
      void this.publishFanCount(client.matchId);
    }
  }

  async close(server?: Server): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.fanRefreshTimer) {
      clearInterval(this.fanRefreshTimer);
      this.fanRefreshTimer = null;
    }
    if (this.unsubReconnect) {
      this.unsubReconnect();
      this.unsubReconnect = null;
    }
    if (server) {
      server.off("upgrade", this.onUpgradeBound);
    }
    const matchIds = [...this.byMatch.keys()];
    for (const client of [...this.clients]) {
      client.ws.close(1001, "Server shutting down");
      this.clients.delete(client);
      client.unsubscribe();
    }
    for (const unsub of this.matchBusUnsubs.values()) {
      unsub();
    }
    this.matchBusUnsubs.clear();
    this.byMatch.clear();
    await Promise.all(
      matchIds.map((m) => this.eventBus.removeFanInstance(m, this.instanceId))
    );
    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
    this.replayPageCache.clear();
    this.replayPageInFlight.clear();
  }
}
