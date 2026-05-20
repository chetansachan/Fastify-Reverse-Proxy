// [fastify-proxy]: draft implementation v1
import type { Redis } from 'ioredis';
import { metaKey, versionKey } from './key.js';
import type { CacheEntry, CacheStore } from './types.js';

export class RedisCacheStore implements CacheStore {
  private available = true;

  constructor(
    private readonly redis: Redis,
    private readonly prefix: string,
  ) {}

  isAvailable(): boolean {
    return this.available;
  }

  async get(key: string): Promise<CacheEntry | null> {
    try {
      const result = await this.redis
        .pipeline()
        .get(metaKey(key))
        .getBuffer(key)
        .exec();
      const metaRaw = result?.[0]?.[1] as string | null | undefined;
      const body = result?.[1]?.[1] as Buffer | null | undefined;
      if (!metaRaw || !body) {
        this.available = true;
        return null;
      }
      this.available = true;
      return { meta: JSON.parse(metaRaw) as CacheEntry['meta'], body: Buffer.from(body) };
    } catch {
      this.available = false;
      return null;
    }
  }

  async set(key: string, entry: CacheEntry, ttlMs: number): Promise<void> {
    try {
      await this.redis
        .pipeline()
        .set(metaKey(key), JSON.stringify(entry.meta), 'PX', Math.max(1, ttlMs))
        .set(key, entry.body, 'PX', Math.max(1, ttlMs))
        .exec();
      this.available = true;
    } catch {
      this.available = false;
    }
  }

  async del(key: string): Promise<void> {
    try {
      await this.redis.del(metaKey(key), key);
      this.available = true;
    } catch {
      this.available = false;
    }
  }

  async getVersion(routeId: string): Promise<number> {
    try {
      const raw = await this.redis.get(versionKey(this.prefix, routeId));
      this.available = true;
      return raw ? Number(raw) : 0;
    } catch {
      this.available = false;
      return 0;
    }
  }

  async bumpVersion(routeId: string): Promise<number> {
    try {
      const value = await this.redis.incr(versionKey(this.prefix, routeId));
      this.available = true;
      return value;
    } catch {
      this.available = false;
      return 0;
    }
  }

  async ping(): Promise<boolean> {
    try {
      await this.redis.ping();
      this.available = true;
      return true;
    } catch {
      this.available = false;
      return false;
    }
  }
}

interface MemoryEntry {
  entry: CacheEntry;
  expiresAt: number;
}

export class MemoryCacheStore implements CacheStore {
  private readonly entries = new Map<string, MemoryEntry>();
  private readonly versions = new Map<string, number>();

  constructor(private readonly clock: () => number = Date.now) {}

  isAvailable(): boolean {
    return true;
  }

  async get(key: string): Promise<CacheEntry | null> {
    const stored = this.entries.get(key);
    if (!stored) return null;
    if (stored.expiresAt <= this.clock()) {
      this.entries.delete(key);
      return null;
    }
    return stored.entry;
  }

  async set(key: string, entry: CacheEntry, ttlMs: number): Promise<void> {
    this.entries.set(key, { entry, expiresAt: this.clock() + ttlMs });
  }

  async del(key: string): Promise<void> {
    this.entries.delete(key);
  }

  async getVersion(routeId: string): Promise<number> {
    return this.versions.get(routeId) ?? 0;
  }

  async bumpVersion(routeId: string): Promise<number> {
    const next = (this.versions.get(routeId) ?? 0) + 1;
    this.versions.set(routeId, next);
    return next;
  }

  async ping(): Promise<boolean> {
    return true;
  }
}
