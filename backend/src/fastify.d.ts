import type { Redis } from 'ioredis';
import type { GatewayConfig } from './config/types.js';
import type { AccessClaims } from './config/types.js';
import type { CacheStore } from './cache/types.js';
import type { SingleFlight } from './cache/single-flight.js';
import type { Metrics } from './observability/metrics.js';
import type { HealthChecker } from './upstream/health-checker.js';
import type { UpstreamRegistry } from './upstream/registry.js';
import type { RetryBudget } from './upstream/retry.js';
import type { RequestContext } from './gateway/context.js';
import type { RequestEventBus } from './observability/event-bus.js';

declare module 'fastify' {
  interface FastifyInstance {
    redis: Redis;
    upstreams: UpstreamRegistry;
    cache: CacheStore;
    metrics: Metrics;
    gatewayConfig: GatewayConfig;
    singleFlight: SingleFlight;
    healthChecker: HealthChecker;
    retryBudget: RetryBudget;
    eventBus: RequestEventBus;
    isShuttingDown: boolean;
    adminToken: string | null;
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }

  interface FastifyRequest {
    gw: RequestContext | null;
  }

  interface FastifyContextConfig {
    gateway?: { routeId?: string };
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: AccessClaims;
    user: AccessClaims;
  }
}

export {};
