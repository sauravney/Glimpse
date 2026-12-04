import type { Redis } from 'ioredis';

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Milliseconds until a slot frees up (0 when allowed). */
  retryAfterMs: number;
}

export interface RateLimitRule {
  /** Namespaced key, e.g. `rl:user:min:<id>`. */
  key: string;
  limit: number;
  windowMs: number;
}

/** Sliding-window-log rate limiter: exact counts, no fixed-window boundary bursts. */
export interface RateLimiter {
  consume(rule: RateLimitRule): Promise<RateLimitResult>;
}

// Atomic: prune expired entries, then either record this hit or report when the
// oldest hit in the window expires.
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)
if count < limit then
  redis.call('ZADD', key, now, member)
  redis.call('PEXPIRE', key, window)
  return {1, limit - count - 1, 0}
end
local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
local retry = window - (now - tonumber(oldest[2]))
if retry < 0 then retry = 0 end
return {0, 0, retry}
`;

type RedisWithLimiter = Redis & {
  glimpseSlidingWindow(
    key: string,
    now: number,
    windowMs: number,
    limit: number,
    member: string,
  ): Promise<[number, number, number]>;
};

export class RedisRateLimiter implements RateLimiter {
  private readonly redis: RedisWithLimiter;
  private seq = 0;

  constructor(redis: Redis) {
    if (!('glimpseSlidingWindow' in redis)) {
      redis.defineCommand('glimpseSlidingWindow', { numberOfKeys: 1, lua: SLIDING_WINDOW_LUA });
    }
    this.redis = redis as RedisWithLimiter;
  }

  async consume({ key, limit, windowMs }: RateLimitRule): Promise<RateLimitResult> {
    const now = Date.now();
    // Unique member so concurrent hits in the same millisecond are all counted.
    const member = `${now}:${process.pid}:${(this.seq = (this.seq + 1) % 1e9)}`;
    const [allowed, remaining, retryAfterMs] = await this.redis.glimpseSlidingWindow(
      key,
      now,
      windowMs,
      limit,
      member,
    );
    return { allowed: allowed === 1, limit, remaining, retryAfterMs };
  }
}

/** Single-process implementation for local development and tests. */
export class MemoryRateLimiter implements RateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly now: () => number = Date.now) {}

  async consume({ key, limit, windowMs }: RateLimitRule): Promise<RateLimitResult> {
    const now = this.now();
    const live = (this.hits.get(key) ?? []).filter((t) => t > now - windowMs);
    if (live.length < limit) {
      live.push(now);
      this.hits.set(key, live);
      return { allowed: true, limit, remaining: limit - live.length, retryAfterMs: 0 };
    }
    this.hits.set(key, live);
    return {
      allowed: false,
      limit,
      remaining: 0,
      retryAfterMs: Math.max(0, live[0]! + windowMs - now),
    };
  }
}
