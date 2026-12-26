import { Redis } from "ioredis";
import type { WsEvent } from "@krikbuzz/shared";

export type EventHandler = (event: WsEvent) => void;

export interface EventBus {
  readonly mode: "redis" | "memory";
  publish(matchId: string, event: WsEvent): Promise<void>;
  subscribe(matchId: string, handler: EventHandler): () => void;
  close(): Promise<void>;
}

const CHANNEL_PREFIX = "krikbuzz:match:";

export class InMemoryEventBus implements EventBus {
  readonly mode = "memory" as const;
  private readonly listeners = new Map<string, Set<EventHandler>>();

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

  async close(): Promise<void> {
    this.listeners.clear();
  }
}

export class RedisEventBus implements EventBus {
  readonly mode = "redis" as const;
  private readonly listeners = new Map<string, Set<EventHandler>>();
  private readonly subscribedChannels = new Set<string>();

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
  }

  static async create(redisUrl: string): Promise<RedisEventBus> {
    const pub = new Redis(redisUrl, {
      maxRetriesPerRequest: 1,
      connectTimeout: 3000,
      lazyConnect: true,
    });
    const sub = new Redis(redisUrl, {
      maxRetriesPerRequest: 1,
      connectTimeout: 3000,
      lazyConnect: true,
    });

    pub.on("error", (err) => console.error("[redis-pub] error:", err.message));
    sub.on("error", (err) => console.error("[redis-sub] error:", err.message));

    try {
      await Promise.all([pub.connect(), sub.connect()]);
      return new RedisEventBus(pub, sub);
    } catch (err) {
      pub.disconnect();
      sub.disconnect();
      throw err;
    }
  }

  async publish(matchId: string, event: WsEvent): Promise<void> {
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
      void this.sub.subscribe(channel).catch((err) => {
        console.error("[redis-bus] subscribe error:", err.message);
      });
    }

    return () => {
      const current = this.listeners.get(matchId);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.listeners.delete(matchId);
        this.subscribedChannels.delete(channel);
        void this.sub.unsubscribe(channel).catch(() => {});
      }
    };
  }

  async close(): Promise<void> {
    this.listeners.clear();
    this.subscribedChannels.clear();
    await Promise.allSettled([this.pub.quit(), this.sub.quit()]);
  }
}

export async function createEventBus(redisUrl?: string): Promise<EventBus> {
  if (!redisUrl || redisUrl.trim().length === 0) {
    console.log("[realtime] REDIS_URL not set; using in-memory EventBus.");
    return new InMemoryEventBus();
  }

  try {
    const bus = await RedisEventBus.create(redisUrl);
    console.log("[realtime] Connected to Redis Pub/Sub EventBus.");
    return bus;
  } catch (err) {
    console.warn(
      "[realtime] Redis unavailable; falling back to in-memory EventBus:",
      err instanceof Error ? err.message : err
    );
    return new InMemoryEventBus();
  }
}
