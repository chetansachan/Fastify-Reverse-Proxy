// [fastify-proxy]: draft implementation v1
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { RouteConfig } from '../../config/types.js';
import { RateLimitedError } from '../../shared/errors.js';
import { FixedWindowLimiter } from '../../rate-limit/fixed-window.js';

type RateLimitHook = (request: FastifyRequest, reply: FastifyReply) => Promise<void>;

export function routeRateLimitPolicy(route: RouteConfig, app: FastifyInstance): RateLimitHook | null {
  const config = route.rateLimit;
  if (!config) return null;

  const limiter = new FixedWindowLimiter(
    app.redis,
    `${app.gatewayConfig.redis.keyPrefix}rl:route:${route.id}:`,
  );

  return async (request, reply) => {
    const context = request.gw;
    context!.rateLimitTier = 'route';

    const userId = context?.userId;
    const useUser = config.key === 'user' || (config.key === 'user-or-ip' && Boolean(userId));
    const identity = useUser && userId ? `user:${userId}` : `ip:${context?.clientIp ?? request.ip}`;

    const result = await limiter.consume(identity, config.max, config.windowMs);

    reply.header('x-ratelimit-limit', String(result.limit));
    reply.header('x-ratelimit-remaining', String(result.remaining));
    reply.header('x-ratelimit-reset', String(Math.max(1, Math.ceil(result.resetMs / 1000))));

    if (!result.allowed) {
      if (context) {
        context.gatewayError = true;
        context.trace.push('rl=429');
      }
      app.metrics.recordRateLimited(route.id, 'route');
      const retryAfterSec = Math.max(1, Math.ceil(result.resetMs / 1000));
      reply.header('retry-after', String(retryAfterSec));
      throw new RateLimitedError(retryAfterSec, `Rate limit exceeded for ${route.id}`);
    }

    context?.trace.push(`rl=ok:${result.remaining}`);

    if (result.degraded) {
      request.log.debug({ route: route.id }, 'route rate limiter degraded: redis unavailable');
    }
  };
}
