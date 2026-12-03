import fp from 'fastify-plugin';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import underPressure from '@fastify/under-pressure';
import type { GatewayConfig } from '../config/types.js';

const HTTP_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];

export default fp(
  async (app, opts: { config: GatewayConfig }) => {
    const { server } = opts.config;

    await app.register(underPressure, {
      // Serverless cold starts can block the event loop past the threshold and
      // fail healthy requests with a spurious 503; the check is meant for
      // long-lived, warmed processes. /readyz covers readiness on Vercel.
      maxEventLoopDelay: process.env.VERCEL ? 0 : server.underPressure.maxEventLoopDelayMs,
      maxHeapUsedBytes: server.underPressure.maxHeapUsedBytes,
      maxRssBytes: server.underPressure.maxRssBytes,
      retryAfter: server.underPressure.retryAfterSec,
      message: 'Gateway is shedding load',
      exposeStatusRoute: false,
    });

    await app.register(helmet, {
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: false,
      hsts: false,
    });

    await app.register(cors, {
      origin: server.cors.origins.length > 0 ? [...server.cors.origins] : false,
      credentials: server.cors.credentials,
      methods: HTTP_METHODS,
      maxAge: 600,
      exposedHeaders: [
        'x-request-id',
        'x-cache',
        'x-ratelimit-limit',
        'x-ratelimit-remaining',
        'x-ratelimit-reset',
        'x-gateway-error',
        'x-gateway-trace',
        'retry-after',
        'server-timing',
      ],
    });
  },
  { name: 'security' },
);
