import { Redis } from "ioredis";
import type { WsEvent } from "@krikbuzz/shared";

export type EventHandler = (event: WsEvent) => void;
export type LifecycleHandler = () => void;

export interface EventBus {
  readonly mode: "redis" | "memory";
  isConnected(): boolean;
  publish(matchId: string, event: WsEvent): Promise<void>;
  subscribe(matchId: string, handler: EventHandler): () => void;
  /** Optional readiness barrier so callers can await Redis SUBSCRIBE ACK before DB replay. */
  waitForSubscription?(matchId: string): Promise<void>;
  onReconnect(handler: LifecycleHandler): () => void;
  onDisconnect(handler: LifecycleHandler): () => void;
  /**
   * Reports local fan count for this instance and returns the cluster-wide sum.
   * Returns null in single-instance memory mode.
   */
  reportFanCount(
    matchId: string,
    instanceId: string,
    localCount: number
  ): Promise<number | null>;
  removeFanInstance(matchId: string, instanceId: string): Promise<void>;
  close(): Promise<void>;
}

const CHANNEL_PREFIX = "krikbuzz:match:";
const FAN_HASH_PREFIX = "krikbuzz:fans:";
const FAN_ENTRY_STALE_MS = 25_000;

interface FanHashEntry {
  c: number;
  t: number;
}

export class InMemoryEventBus implements EventBus {
  readonly mode = "memory" as const;
  private readonly listeners = new Map<string, Set<EventHandler>>();

  isConnected(): boolean {
    return true;
  }

  async publish(matchId: string, event: WsEvent): Promise<void> {
    const handlers = this.listeners.get(matchId);
    if (!handlers) return;
    for (const handler of [...handlers]) {
      handler(event);
    }
  }

  subscribe(matchId: string, handler: EventHandler): () => void {
    let handlers = this.listeners.get(matchId);
    if (!handlers) {
      handlers = new Set();
      this.listeners.set(matchId, handlers);
    }
    handlers.add(handler);
    return () => {
      const current = this.listeners.get(matchId);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) this.listeners.delete(matchId);
    };
  }

  onReconnect(_handler: LifecycleHandler): () => void {
    return () => {};
  }

  onDisconnect(_handler: LifecycleHandler): () => void {
    return () => {};
  }

  async reportFanCount(
    _matchId: string,
    _instanceId: string,
    _localCount: number
  ): Promise<number | null> {
    return null;
  }

  async removeFanInstance(_matchId: string, _instanceId: string): Promise<void> {}

  async close(): Promise<void> {
    this.listeners.clear();
  }
}

export class RedisEventBus implements EventBus {
  readonly mode = "redis" as const;
  private readonly listeners = new Map<string, Set<EventHandler>>();
  private readonly subscribedChannels = new Set<string>();
  private readonly channelReady = new Map<string, Promise<void>>();
  private readonly reconnectHandlers = new Set<LifecycleHandler>();
  private readonly disconnectHandlers = new Set<LifecycleHandler>();
  private subConnected = true;
  private pubConnected = true;
  private hadDisconnect = false;
  private pubHadDisconnect = false;
  private closed = false;

  private constructor(
    private readonly pub: Redis,
    private readonly sub: Redis
  ) {
    this.sub.on("message", (channel: string, raw: string) => {
      if (!channel.startsWith(CHANNEL_PREFIX)) return;
      const matchId = channel.slice(CHANNEL_PREFIX.length);
      const handlers = this.listeners.get(matchId);
      if (!handlers || handlers.size === 0) return;

      try {
        const event = JSON.parse(raw) as WsEvent;
        for (const handler of [...handlers]) {
          handler(event);
        }
      } catch (err) {
        console.error("[redis-bus] Failed to parse event:", err);
      }
    });

    this.sub.on("close", () => {
      if (this.closed) return;
      this.subConnected = false;
      this.hadDisconnect = true;
      console.error("[redis-sub] Connection closed; waiting to reconnect.");
      for (const h of [...this.disconnectHandlers]) h();
    });

    this.sub.on("reconnecting", (delayMs: number) => {
      if (this.closed) return;
      this.hadDisconnect = true;
      console.warn(`[redis-sub] Reconnecting in ${delayMs}ms...`);
    });

    this.sub.on("ready", () => {
      this.subConnected = true;
      if (this.closed) return;
      // Re-subscribe all tracked channels explicitly on ready.
      for (const channel of this.subscribedChannels) {
        void this.sub.subscribe(channel).catch((err) => {
          console.error(`[redis-sub] Resubscribe failed for ${channel}:`, err.message);
        });
      }
      if (this.hadDisconnect) {
        this.hadDisconnect = false;
        console.log("[redis-sub] Reconnected to Redis; triggering DB backfill.");
        for (const h of [...this.reconnectHandlers]) h();
      }
    });

    this.pub.on("close", () => {
      if (this.closed) return;
      this.pubConnected = false;
      this.pubHadDisconnect = true;
      console.error("[redis-pub] Connection closed; waiting to reconnect.");
    });

    this.pub.on("ready", () => {
      this.pubConnected = true;
      if (this.closed) return;
      console.log("[redis-pub] Redis publisher ready.");
      if (this.pubHadDisconnect) {
        this.pubHadDisconnect = false;
        // Backfill again once pub recovers in case a ball failed to publish after sub reconnected.
        for (const h of [...this.reconnectHandlers]) h();
      }
    });
  }

  static async create(redisUrl: string): Promise<RedisEventBus> {
    const retryStrategy = (times: number) => Math.min(times * 200, 1500);

    const pub = new Redis(redisUrl, {
      connectTimeout: 4000,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy,
      lazyConnect: true,
    });
    const sub = new Redis(redisUrl, {
      connectTimeout: 4000,
      maxRetriesPerRequest: null,
      autoResubscribe: true,
      retryStrategy,
      lazyConnect: true,
    });

    const fmtErr = (err: Error & { code?: string }) => err.message || err.code || String(err);
    pub.on("error", (err) => console.error("[redis-pub] error:", fmtErr(err)));
    sub.on("error", (err) => console.error("[redis-sub] error:", fmtErr(err)));

    try {
      await Promise.all([pub.connect(), sub.connect()]);
      // Wait for initial ping so we never silently accept a broken endpoint.
      await pub.ping();
      return new RedisEventBus(pub, sub);
    } catch (err) {
      pub.disconnect();
      sub.disconnect();
      throw err;
    }
  }

  isConnected(): boolean {
    return this.pubConnected && this.subConnected && !this.closed;
  }

  onReconnect(handler: LifecycleHandler): () => void {
    this.reconnectHandlers.add(handler);
    return () => {
      this.reconnectHandlers.delete(handler);
    };
  }

  onDisconnect(handler: LifecycleHandler): () => void {
    this.disconnectHandlers.add(handler);
    return () => {
      this.disconnectHandlers.delete(handler);
    };
  }

  async publish(matchId: string, event: WsEvent): Promise<void> {
    if (this.closed) return;
    if (!this.pubConnected || this.pub.status !== "ready") {
      throw new Error(`Redis publisher unavailable (status=${this.pub.status})`);
    }
    // Publish ONLY to Redis; subscribers (including local instance) receive once from Redis.
    await this.pub.publish(`${CHANNEL_PREFIX}${matchId}`, JSON.stringify(event));
  }

  subscribe(matchId: string, handler: EventHandler): () => void {
    const channel = `${CHANNEL_PREFIX}${matchId}`;
    let handlers = this.listeners.get(matchId);
    if (!handlers) {
      handlers = new Set();
      this.listeners.set(matchId, handlers);
    }
    handlers.add(handler);

    if (!this.subscribedChannels.has(channel)) {
      this.subscribedChannels.add(channel);
      if (this.subConnected) {
        const ready = this.sub
          .subscribe(channel)
          .then(() => undefined)
          .catch((err) => {
            console.error("[redis-bus] subscribe error:", err.message);
          });
        this.channelReady.set(channel, ready);
      }
    }

    return () => {
      const current = this.listeners.get(matchId);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.listeners.delete(matchId);
        this.subscribedChannels.delete(channel);
        this.channelReady.delete(channel);
        if (this.subConnected) {
          void this.sub.unsubscribe(channel).catch(() => {});
        }
      }
    };
  }

  async waitForSubscription(matchId: string): Promise<void> {
    const channel = `${CHANNEL_PREFIX}${matchId}`;
    const ready = this.channelReady.get(channel);
    if (ready) await ready;
  }

  private async computeAndBroadcastFanSum(matchId: string): Promise<number> {
    const hashKey = `${FAN_HASH_PREFIX}${matchId}`;
    const rawEntries = await this.pub.hgetall(hashKey);
    const now = Date.now();
    let total = 0;
    const staleFields: string[] = [];

    for (const [instId, raw] of Object.entries(rawEntries)) {
      try {
        const parsed = JSON.parse(raw) as FanHashEntry;
        if (typeof parsed.c === "number" && typeof parsed.t === "number") {
          if (now - parsed.t <= FAN_ENTRY_STALE_MS) {
            total += Math.max(0, parsed.c);
          } else {
            staleFields.push(instId);
          }
        } else {
          staleFields.push(instId);
        }
      } catch {
        staleFields.push(instId);
      }
    }

    if (staleFields.length > 0) {
      await this.pub.hdel(hashKey, ...staleFields);
    }

    await this.publish(matchId, { type: "fans", matchId, count: total });
    return total;
  }

  async reportFanCount(
    matchId: string,
    instanceId: string,
    localCount: number
  ): Promise<number | null> {
    if (this.closed || !this.pubConnected || this.pub.status !== "ready") {
      return null;
    }
    const hashKey = `${FAN_HASH_PREFIX}${matchId}`;
    try {
      if (localCount <= 0) {
        await this.pub.hdel(hashKey, instanceId);
      } else {
        const entry: FanHashEntry = { c: localCount, t: Date.now() };
        await this.pub.hset(hashKey, instanceId, JSON.stringify(entry));
        await this.pub.expire(hashKey, 120);
      }
      return await this.computeAndBroadcastFanSum(matchId);
    } catch (err) {
      console.error(
        "[redis-bus] reportFanCount error:",
        err instanceof Error ? err.message : err
      );
      return null;
    }
  }

  async removeFanInstance(matchId: string, instanceId: string): Promise<void> {
    if (this.closed || !this.pubConnected || this.pub.status !== "ready") {
      return;
    }
    const hashKey = `${FAN_HASH_PREFIX}${matchId}`;
    try {
      await this.pub.hdel(hashKey, instanceId);
      await this.computeAndBroadcastFanSum(matchId);
    } catch (err) {
      console.error(
        "[redis-bus] removeFanInstance error:",
        err instanceof Error ? err.message : err
      );
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    this.listeners.clear();
    this.subscribedChannels.clear();
    this.reconnectHandlers.clear();
    this.disconnectHandlers.clear();
    await Promise.allSettled([this.pub.quit(), this.sub.quit()]);
    this.pub.disconnect();
    this.sub.disconnect();
  }
}

export async function createEventBus(
  redisUrl: string | undefined,
  nodeEnv: "development" | "test" | "production" = "development"
): Promise<EventBus> {
  const isProd = nodeEnv === "production";
  const trimmedUrl = redisUrl?.trim();

  if (!trimmedUrl) {
    if (isProd) {
      throw new Error(
        "REDIS_URL is required in production. Refusing silent in-memory fallback."
      );
    }
    console.log("[realtime] REDIS_URL not set; using in-memory EventBus (non-production).");
    return new InMemoryEventBus();
  }

  try {
    const bus = await RedisEventBus.create(trimmedUrl);
    console.log("[realtime] Connected to Redis Pub/Sub EventBus.");
    return bus;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (isProd) {
      console.error("[realtime] Fatal: Redis connection failed in production:", message);
      throw new Error(`Redis is required in production but failed to connect: ${message}`);
    }
    console.warn(
      "[realtime] Redis unavailable in non-production; falling back to in-memory EventBus:",
      message
    );
    return new InMemoryEventBus();
  }
}
