import crypto from "node:crypto";
import { Redis } from "ioredis";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
  backend: "redis" | "memory-fallback";
}

export interface ChatRateLimiter {
  consume(userId: string): Promise<RateLimitResult>;
  close(): Promise<void>;
}

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)

if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retry = window
  if #oldest >= 2 then
    retry = math.max(1, math.ceil(tonumber(oldest[2]) + window - now))
  end
  redis.call('PEXPIRE', key, window + 2000)
  return {0, 0, retry}
end

redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window + 2000)
return {1, limit - count - 1, 0}
`;

export class InMemorySlidingLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number
  ) {}

  consume(userId: string, now = Date.now()): RateLimitResult {
    const cutoff = now - this.windowMs;
    const arr = (this.hits.get(userId) ?? []).filter((t) => t > cutoff);

    if (arr.length >= this.limit) {
      const retryAfterMs = Math.max(1, Math.ceil(arr[0]! + this.windowMs - now));
      this.hits.set(userId, arr);
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs,
        backend: "memory-fallback",
      };
    }

    arr.push(now);
    this.hits.set(userId, arr);

    // Opportunistic prune so long-running processes never leak memory.
    if (this.hits.size > 10_000) {
      for (const [k, list] of this.hits) {
        const alive = list.filter((t) => t > cutoff);
        if (alive.length === 0) this.hits.delete(k);
        else this.hits.set(k, alive);
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, this.limit - arr.length),
      retryAfterMs: 0,
      backend: "memory-fallback",
    };
  }
}

export class HybridChatRateLimiter implements ChatRateLimiter {
  private readonly fallback: InMemorySlidingLimiter;
  private redis: Redis | null = null;
  private readonly limit: number;
  private readonly windowMs: number;

  private constructor(
    limit: number,
    windowMs: number,
    redis: Redis | null
  ) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.redis = redis;
    this.fallback = new InMemorySlidingLimiter(limit, windowMs);
  }

  static async create(
    redisUrl: string | undefined,
    limit = 5,
    windowMs = 10_000
  ): Promise<HybridChatRateLimiter> {
    if (!redisUrl || redisUrl.trim().length === 0) {
      return new HybridChatRateLimiter(limit, windowMs, null);
    }

    const client = new Redis(redisUrl, {
      connectTimeout: 3000,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: (times) => Math.min(times * 250, 2000),
      lazyConnect: true,
    });
    client.on("error", (err) => {
      console.warn("[chat-rl] Redis error:", err.message || err);
    });

    try {
      await client.connect();
      await client.ping();
      return new HybridChatRateLimiter(limit, windowMs, client);
    } catch (err) {
      console.warn(
        "[chat-rl] Redis unavailable at startup; using per-process fallback until Redis recovers:",
        err instanceof Error ? err.message : err
      );
      return new HybridChatRateLimiter(limit, windowMs, client);
    }
  }

  async consume(userId: string): Promise<RateLimitResult> {
    if (this.redis && this.redis.status === "ready") {
      try {
        const now = Date.now();
        const key = `krikbuzz:rl:chat:${userId}`;
        const member = `${now}:${crypto.randomUUID()}`;
        const raw = (await this.redis.eval(
          SLIDING_WINDOW_LUA,
          1,
          key,
          String(now),
          String(this.windowMs),
          String(this.limit),
          member
        )) as [number, number, number];
        return {
          allowed: Number(raw[0]) === 1,
          remaining: Math.max(0, Number(raw[1])),
          retryAfterMs: Math.max(0, Number(raw[2])),
          backend: "redis",
        };
      } catch (err) {
        console.warn(
          "[chat-rl] Redis eval failed during outage; applying per-process fallback limit (5/10s per instance):",
          err instanceof Error ? err.message : err
        );
      }
    }

    // Explicit outage policy: degrade to per-process 5/10s window rather than disabling limit or failing chat.
    return this.fallback.consume(userId);
  }

  async close(): Promise<void> {
    if (this.redis) {
      await Promise.allSettled([this.redis.quit()]);
      this.redis.disconnect();
      this.redis = null;
    }
  }
}
