import { randomUUID } from 'node:crypto';
import { parseConfigSource } from '../../src/config/load.js';
import type { GatewayConfig } from '../../src/config/types.js';

export interface FixtureUpstream {
  instances: string[];
  strategy?: 'round_robin' | 'least_connections' | 'weighted';
  weights?: number[];
  circuitBreaker?: {
    window?: string;
    minRequests?: number;
    failureRate?: number;
    openFor?: string;
    halfOpenProbes?: number;
  };
  retries?: { max?: number; methods?: string[] };
  healthCheck?: {
    path?: string;
    intervalMs?: number;
    timeoutMs?: number;
    unhealthyThreshold?: number;
    healthyThreshold?: number;
  };
  timeouts?: { connectMs?: number; headersMs?: number; bodyMs?: number };
}

export interface FixtureRoute {
  id: string;
  prefix: string;
  upstream: string;
  methods?: string[];
  auth?: 'none' | 'optional' | 'required';
  roles?: string[];
  rateLimit?: { max: number; window: string; key?: 'ip' | 'user' | 'user-or-ip' };
  cache?: {
    ttl: string;
    staleIfError?: string;
    vary?: string[];
    maxBodyBytes?: string;
    invalidateOnWrite?: boolean;
    cacheableStatuses?: number[];
  };
  bodyLimit?: string;
  timeoutMs?: number;
  stripPrefix?: boolean;
  addPrefix?: string;
}

export interface FixtureOptions {
  redisUrl: string;
  prefix?: string;
  adminToken?: string | null;
  demoMode?: boolean;
  upstreams: Record<string, FixtureUpstream>;
  routes: FixtureRoute[];
  auth: {
    issuer: string;
    audience: string;
    jwksUrl: string;
    denylist?: { enabled: boolean; failClosed: boolean };
    forwardAuthorization?: boolean;
  };
  server?: {
    globalRateLimit?: { max: number; window: string };
    trustProxy?: boolean | number | string;
    bodyLimit?: string;
    cors?: { origins: string[]; credentials: boolean };
  };
}

export function testPrefix(): string {
  return `gwtest:${randomUUID()}:`;
}

export function makeConfig(options: FixtureOptions): GatewayConfig {
  const raw = {
    server: {
      globalRateLimit: options.server?.globalRateLimit ?? { max: 100_000, window: '1m' },
      trustProxy: options.server?.trustProxy ?? false,
      bodyLimit: options.server?.bodyLimit ?? '1MB',
      ...(options.server?.cors ? { cors: options.server.cors } : {}),
    },
    auth: {
      issuer: options.auth.issuer,
      audience: options.auth.audience,
      jwks: options.auth.jwksUrl,
      algorithms: ['RS256'],
      denylist: options.auth.denylist ?? { enabled: false, failClosed: true },
      forwardAuthorization: options.auth.forwardAuthorization ?? false,
    },
    redis: {
      url: options.redisUrl,
      keyPrefix: options.prefix ?? testPrefix(),
    },
    admin: { token: options.adminToken ?? null, demoMode: options.demoMode ?? false },
    upstreams: Object.fromEntries(
      Object.entries(options.upstreams).map(([name, upstream]) => [
        name,
        {
          strategy: upstream.strategy,
          instances: upstream.instances.map((url, index) => ({ url, weight: upstream.weights?.[index] ?? 1 })),
          circuitBreaker: upstream.circuitBreaker,
          retries: upstream.retries,
          healthCheck: {
            intervalMs: 600_000,
            timeoutMs: 400,
            ...upstream.healthCheck,
          },
          timeouts: upstream.timeouts,
        },
      ]),
    ),
    routes: options.routes.map((route) => ({
      methods: ['GET', 'HEAD'],
      auth: 'required',
      ...route,
    })),
  };

  return parseConfigSource(JSON.stringify(raw), {}, null);
}
