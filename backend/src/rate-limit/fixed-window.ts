// [fastify-proxy]: draft implementation v1
import type { Redis } from 'ioredis';

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetMs: number;
  degraded: boolean;
}

const SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
return {current, ttl}
`;

export class FixedWindowLimiter {
  constructor(
    private readonly redis: Redis,
    private readonly prefix: string,
  ) {}

  async consume(identity: string, max: number, windowMs: number): Promise<RateLimitResult> {
    const key = `${this.prefix}${identity}`;
    try {
      const result = (await this.redis.eval(SCRIPT, 1, key, String(windowMs))) as [number, number];
      const current = Number(result[0]);
      const ttl = Number(result[1]);
      const remaining = Math.max(0, max - current);
      return {
        allowed: current <= max,
        limit: max,
        remaining,
        resetMs: ttl > 0 ? ttl : windowMs,
        degraded: false,
      };
    } catch {
      return { allowed: true, limit: max, remaining: Math.max(0, max - 1), resetMs: windowMs, degraded: true };
    }
  }
}
