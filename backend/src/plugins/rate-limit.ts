import fp from 'fastify-plugin';
import rateLimit from '@fastify/rate-limit';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { GatewayConfig } from '../config/types.js';
import { RateLimitedError } from '../shared/errors.js';

const PUBLIC_PATHS = new Set(['/livez', '/readyz', '/health', '/metrics']);

type RateLimitHook = (request: FastifyRequest, reply: FastifyReply) => Promise<void>;

export default fp(
  async (app, opts: { config: GatewayConfig }) => {
    const { max, windowMs } = opts.config.server.globalRateLimit;

    await app.register(rateLimit, {
      global: false,
      redis: app.redis,
      nameSpace: `${opts.config.redis.keyPrefix}rl:`,
      skipOnError: true,
      addHeaders: {
        'x-ratelimit-limit': true,
        'x-ratelimit-remaining': true,
        'x-ratelimit-reset': true,
        'retry-after': true,
      },
    });

    const hook = app.rateLimit({
      max,
      timeWindow: windowMs,
      skipOnError: true,
      keyGenerator: (request) => `global:${request.gw?.clientIp ?? request.ip}`,
      allowList: (request) => PUBLIC_PATHS.has(request.url.split('?')[0] ?? ''),
      errorResponseBuilder: (_request, context) =>
        new RateLimitedError(Math.max(1, Math.ceil(context.ttl / 1000))),
      onExceeded: (request) => {
        const context = request.gw;
        if (context) {
          context.rateLimitTier = 'ip';
          context.gatewayError = true;
          context.trace.push('rl_ip=429');
        }
        app.metrics.recordRateLimited(context?.routeId ?? 'unmatched', 'ip');
      },
    });

    app.addHook('onRequest', async (request, reply) => {
      if (request.gw) {
        request.gw.rateLimitTier = 'ip';
      }
      await (hook as unknown as RateLimitHook)(request, reply);
      if (request.gw && !request.gw.gatewayError) {
        request.gw.trace.push('rl_ip=ok');
      }
    });
  },
  { name: 'rate-limit' },
);
