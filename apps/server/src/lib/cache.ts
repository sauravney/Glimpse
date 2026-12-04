import type { Redis } from 'ioredis';

export interface CachedAnswer {
  text: string;
  model: string;
  createdAt: number;
}

export interface ResponseCache {
  get(key: string): Promise<CachedAnswer | null>;
  set(key: string, value: CachedAnswer, ttlSeconds: number): Promise<void>;
}

export class RedisResponseCache implements ResponseCache {
  constructor(private readonly redis: Redis) {}

  async get(key: string): Promise<CachedAnswer | null> {
    const raw = await this.redis.get(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as CachedAnswer;
    } catch {
      await this.redis.del(key);
      return null;
    }
  }

  async set(key: string, value: CachedAnswer, ttlSeconds: number): Promise<void> {
    await this.redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
  }
}

/** Bounded LRU-ish in-memory cache for local development and tests. */
export class MemoryResponseCache implements ResponseCache {
  private readonly store = new Map<string, { value: CachedAnswer; expiresAt: number }>();

  constructor(private readonly maxEntries = 1000) {}

  async get(key: string): Promise<CachedAnswer | null> {
    const hit = this.store.get(key);
    if (!hit) return null;
    if (hit.expiresAt < Date.now()) {
      this.store.delete(key);
      return null;
    }
    // Refresh recency.
    this.store.delete(key);
    this.store.set(key, hit);
    return hit.value;
  }

  async set(key: string, value: CachedAnswer, ttlSeconds: number): Promise<void> {
    if (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  }
}
