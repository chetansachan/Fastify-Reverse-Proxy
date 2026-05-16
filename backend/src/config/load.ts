import { readFileSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { asRouteId, asUpstreamName } from '../shared/brand.js';
import { parseDuration, parseSize } from '../shared/duration.js';
import { ConfigError } from './errors.js';
import { schemaErrors } from './schema.js';
import type {
  AuthConfig,
  CacheConfig,
  GatewayConfig,
  HealthCheckConfig,
  HttpMethod,
  RateLimitConfig,
  RawAuthConfig,
  RawConfig,
  RawInstanceConfig,
  RawRouteConfig,
  RawServerConfig,
  RawUpstreamConfig,
  RouteConfig,
  ServerConfig,
  UpstreamConfig,
} from './types.js';
import { validateConfig } from './validate.js';

export interface LoadConfigOptions {
  path: string;
  env?: NodeJS.ProcessEnv;
}

interface DefaultedServer {
  port: number;
  host: string;
  trustProxy: boolean | number | string;
  globalRateLimit: { max: number; window: string };
  requestTimeoutMs: number;
  keepAliveTimeoutMs: number;
  headersTimeoutMs: number;
  bodyLimit: string;
  drainDelayMs: number;
  cors: { origins: string[]; credentials: boolean };
  underPressure: {
    maxEventLoopDelayMs: number;
    maxHeapUsedBytes: number;
    maxRssBytes: number;
    retryAfterSec: number;
  };
}

interface DefaultedAuth {
  issuer: string;
  audience: string;
  jwks: string;
  algorithms: string[];
  clockToleranceSec: number;
  denylist: { enabled: boolean; failClosed: boolean };
  forwardAuthorization: boolean;
}

interface DefaultedUpstream {
  strategy: 'round_robin' | 'least_connections' | 'weighted';
  instances: { url: string; weight: number }[];
  timeouts: { connectMs: number; headersMs: number; bodyMs: number };
  healthCheck: {
    path: string;
    intervalMs: number;
    timeoutMs: number;
    unhealthyThreshold: number;
    healthyThreshold: number;
  };
  circuitBreaker: {
    window: string;
    minRequests: number;
    failureRate: number;
    openFor: string;
    halfOpenProbes: number;
  };
  retries: { max: number; methods: HttpMethod[] };
}

interface DefaultedRoute {
  id: string;
  prefix: string;
  upstream: string;
  methods: HttpMethod[];
  auth: 'none' | 'optional' | 'required';
  roles: string[] | null;
  rateLimit: { max: number; window: string; key: 'ip' | 'user' | 'user-or-ip' } | null;
  cache: {
    ttl: string;
    staleIfError: string;
    vary: string[];
    maxBodyBytes: string;
    invalidateOnWrite: boolean;
    cacheableStatuses: number[];
  } | null;
  bodyLimit: string | null;
  timeoutMs: number | null;
  stripPrefix: boolean;
  addPrefix: string | null;
}

interface DefaultedConfig {
  server: DefaultedServer;
  auth: DefaultedAuth;
  redis: { url: string; keyPrefix: string };
  admin: { token: string | null; demoMode: boolean };
  upstreams: Record<string, DefaultedUpstream>;
  routes: DefaultedRoute[];
}

const ENV_PATTERN = /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g;

export function interpolateEnv(source: string, env: NodeJS.ProcessEnv = process.env): string {
  return source.replace(ENV_PATTERN, (_match, name: string, fallback: string | undefined) => {
    const value = env[name] ?? fallback;
    if (value === undefined) {
      throw new ConfigError([`environment variable ${name} referenced by the config is not set`]);
    }
    return value;
  });
}

export function parseConfigSource(source: string, env: NodeJS.ProcessEnv = process.env, sourcePath: string | null = null): GatewayConfig {
  let document: unknown;
  try {
    document = parseYaml(interpolateEnv(source, env));
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    throw new ConfigError([`YAML parse error: ${(error as Error).message}`]);
  }

  if (document === null || typeof document !== 'object' || Array.isArray(document)) {
    throw new ConfigError(['the config document must be a mapping']);
  }

  const raw = document as RawConfig;
  const withDefaults = applyDefaults(raw);
  const errors = schemaErrors(withDefaults);
  if (errors.length > 0) {
    throw new ConfigError(errors);
  }

  const config = normalize(withDefaults, sourcePath);
  validateConfig(config);
  return deepFreeze(config);
}

export function loadConfig({ path, env = process.env }: LoadConfigOptions): GatewayConfig {
  let source: string;
  try {
    source = readFileSync(path, 'utf8');
  } catch (error) {
    throw new ConfigError([`cannot read ${path}: ${(error as NodeJS.ErrnoException).message}`]);
  }
  return parseConfigSource(source, env, path);
}

function applyDefaults(raw: RawConfig): DefaultedConfig {
  return {
    server: withServerDefaults(raw.server),
    auth: withAuthDefaults(raw.auth),
    redis: {
      url: raw.redis?.url ?? 'redis://127.0.0.1:6379',
      keyPrefix: raw.redis?.keyPrefix ?? 'gw:',
    },
    admin: {
      token: raw.admin?.token ?? null,
      demoMode: raw.admin?.demoMode ?? false,
    },
    upstreams: Object.fromEntries(
      Object.entries(raw.upstreams ?? {}).map(([name, upstream]) => [name, withUpstreamDefaults(upstream)]),
    ),
    routes: (raw.routes ?? []).map((route) => withRouteDefaults(route)),
  };
}

function withServerDefaults(raw: RawServerConfig | undefined): DefaultedServer {
  return {
    port: raw?.port ?? 8080,
    host: raw?.host ?? '0.0.0.0',
    trustProxy: raw?.trustProxy ?? false,
    globalRateLimit: {
      max: raw?.globalRateLimit?.max ?? 1000,
      window: raw?.globalRateLimit?.window ?? '1m',
    },
    requestTimeoutMs: raw?.requestTimeoutMs ?? 30_000,
    keepAliveTimeoutMs: raw?.keepAliveTimeoutMs ?? 65_000,
    headersTimeoutMs: raw?.headersTimeoutMs ?? 20_000,
    bodyLimit: raw?.bodyLimit ?? '1MB',
    drainDelayMs: raw?.drainDelayMs ?? 2_000,
    cors: {
      origins: raw?.cors?.origins ?? [],
      credentials: raw?.cors?.credentials ?? false,
    },
    underPressure: {
      maxEventLoopDelayMs: raw?.underPressure?.maxEventLoopDelayMs ?? 1_000,
      maxHeapUsedBytes: raw?.underPressure?.maxHeapUsedBytes ?? 1_073_741_824,
      maxRssBytes: raw?.underPressure?.maxRssBytes ?? 1_610_612_736,
      retryAfterSec: raw?.underPressure?.retryAfterSec ?? 1,
    },
  };
}

function withAuthDefaults(raw: RawAuthConfig | undefined): DefaultedAuth {
  if (!raw) {
    throw new ConfigError(['auth: required (issuer, audience and jwks must be configured)']);
  }
  return {
    issuer: raw.issuer,
    audience: raw.audience,
    jwks: raw.jwks,
    algorithms: raw.algorithms ?? ['RS256'],
    clockToleranceSec: raw.clockToleranceSec ?? 5,
    denylist: {
      enabled: raw.denylist?.enabled ?? false,
      failClosed: raw.denylist?.failClosed ?? true,
    },
    forwardAuthorization: raw.forwardAuthorization ?? false,
  };
}

function withUpstreamDefaults(raw: RawUpstreamConfig): DefaultedUpstream {
  return {
    strategy: raw.strategy ?? 'round_robin',
    instances: raw.instances.map((instance) => ({ url: instance.url, weight: instance.weight ?? 1 })),
    timeouts: {
      connectMs: raw.timeouts?.connectMs ?? 1_000,
      headersMs: raw.timeouts?.headersMs ?? 3_000,
      bodyMs: raw.timeouts?.bodyMs ?? 10_000,
    },
    healthCheck: {
      path: raw.healthCheck?.path ?? '/health',
      intervalMs: raw.healthCheck?.intervalMs ?? 5_000,
      timeoutMs: raw.healthCheck?.timeoutMs ?? 1_000,
      unhealthyThreshold: raw.healthCheck?.unhealthyThreshold ?? 3,
      healthyThreshold: raw.healthCheck?.healthyThreshold ?? 2,
    },
    circuitBreaker: {
      window: raw.circuitBreaker?.window ?? '30s',
      minRequests: raw.circuitBreaker?.minRequests ?? 10,
      failureRate: raw.circuitBreaker?.failureRate ?? 0.5,
      openFor: raw.circuitBreaker?.openFor ?? '15s',
      halfOpenProbes: raw.circuitBreaker?.halfOpenProbes ?? 2,
    },
    retries: {
      max: raw.retries?.max ?? 0,
      methods: raw.retries?.methods ?? ['GET', 'HEAD'],
    },
  };
}

function withRouteDefaults(raw: RawRouteConfig): DefaultedRoute {
  const auth = raw.auth ?? 'required';
  return {
    id: raw.id,
    prefix: raw.prefix,
    upstream: raw.upstream,
    methods: raw.methods ?? ['GET', 'HEAD'],
    auth,
    roles: raw.roles ?? null,
    rateLimit: raw.rateLimit ? { max: raw.rateLimit.max, window: raw.rateLimit.window, key: raw.rateLimit.key ?? 'ip' } : null,
    cache: raw.cache
      ? {
          ttl: raw.cache.ttl,
          staleIfError: raw.cache.staleIfError ?? '0ms',
          vary: raw.cache.vary ?? (auth === 'none' ? ['none'] : ['user']),
          maxBodyBytes: raw.cache.maxBodyBytes ?? '1MB',
          invalidateOnWrite: raw.cache.invalidateOnWrite ?? false,
          cacheableStatuses: raw.cache.cacheableStatuses ?? [200],
        }
      : null,
    bodyLimit: raw.bodyLimit ?? null,
    timeoutMs: raw.timeoutMs ?? null,
    stripPrefix: raw.stripPrefix ?? false,
    addPrefix: raw.addPrefix ?? null,
  };
}

function normalize(parsed: DefaultedConfig, sourcePath: string | null): GatewayConfig {
  const durations: string[] = [];
  const parseOrRecord = <T>(fn: () => T, label: string, fallback: T): T => {
    try {
      return fn();
    } catch (error) {
      durations.push(`${label}: ${(error as Error).message}`);
      return fallback;
    }
  };

  const server: ServerConfig = {
    port: parsed.server.port,
    host: parsed.server.host,
    trustProxy: parsed.server.trustProxy as boolean | string,
    globalRateLimit: {
      max: parsed.server.globalRateLimit.max,
      windowMs: parseOrRecord(() => parseDuration(parsed.server.globalRateLimit.window), 'server.globalRateLimit.window', 0),
    },
    requestTimeoutMs: parsed.server.requestTimeoutMs,
    keepAliveTimeoutMs: parsed.server.keepAliveTimeoutMs,
    headersTimeoutMs: parsed.server.headersTimeoutMs,
    bodyLimitBytes: parseOrRecord(() => parseSize(parsed.server.bodyLimit), 'server.bodyLimit', 0),
    drainDelayMs: parsed.server.drainDelayMs,
    cors: { origins: parsed.server.cors.origins, credentials: parsed.server.cors.credentials },
    underPressure: parsed.server.underPressure,
  };

  const auth: AuthConfig = {
    issuer: parsed.auth.issuer,
    audience: parsed.auth.audience,
    jwksUrl: parsed.auth.jwks,
    algorithms: parsed.auth.algorithms,
    clockToleranceSec: parsed.auth.clockToleranceSec,
    denylist: parsed.auth.denylist,
    forwardAuthorization: parsed.auth.forwardAuthorization,
  };

  const upstreams = new Map(
    Object.entries(parsed.upstreams).map(([name, upstream]) => {
      const healthCheck: HealthCheckConfig = upstream.healthCheck;
      const config: UpstreamConfig = {
        name: asUpstreamName(name),
        strategy: upstream.strategy,
        instances: upstream.instances.map((instance: Required<RawInstanceConfig>) => ({ url: instance.url, weight: instance.weight })),
        timeouts: upstream.timeouts,
        healthCheck,
        circuitBreaker: {
          windowMs: parseOrRecord(() => parseDuration(upstream.circuitBreaker.window), `upstreams.${name}.circuitBreaker.window`, 0),
          minRequests: upstream.circuitBreaker.minRequests,
          failureRate: upstream.circuitBreaker.failureRate,
          openForMs: parseOrRecord(() => parseDuration(upstream.circuitBreaker.openFor), `upstreams.${name}.circuitBreaker.openFor`, 0),
          halfOpenProbes: upstream.circuitBreaker.halfOpenProbes,
        },
        retries: upstream.retries,
      };
      return [asUpstreamName(name), config] as const;
    }),
  );

  const routes: RouteConfig[] = parsed.routes.map((route, index) => {
    const label = `routes[${index}]`;
    const rateLimit: RateLimitConfig | null = route.rateLimit
      ? {
          max: route.rateLimit.max,
          windowMs: parseOrRecord(() => parseDuration(route.rateLimit!.window), `${label}.rateLimit.window`, 0),
          key: route.rateLimit.key ?? 'ip',
        }
      : null;

    const cache: CacheConfig | null = route.cache
      ? {
          ttlMs: parseOrRecord(() => parseDuration(route.cache!.ttl), `${label}.cache.ttl`, 0),
          staleIfErrorMs: parseOrRecord(() => parseDuration(route.cache!.staleIfError!), `${label}.cache.staleIfError`, 0),
          vary: route.cache.vary,
          maxBodyBytes: parseOrRecord(() => parseSize(route.cache!.maxBodyBytes), `${label}.cache.maxBodyBytes`, 0),
          invalidateOnWrite: route.cache.invalidateOnWrite,
          cacheableStatuses: route.cache.cacheableStatuses,
        }
      : null;

    return {
      id: asRouteId(route.id),
      prefix: route.prefix,
      upstream: asUpstreamName(route.upstream),
      methods: route.methods as HttpMethod[],
      auth: route.auth,
      roles: route.roles,
      rateLimit,
      cache,
      bodyLimitBytes: route.bodyLimit
        ? parseOrRecord(() => parseSize(route.bodyLimit!), `${label}.bodyLimit`, 0)
        : null,
      timeoutMs: route.timeoutMs,
      stripPrefix: route.stripPrefix,
      addPrefix: route.addPrefix,
    };
  });

  if (durations.length > 0) {
    throw new ConfigError(durations);
  }

  return {
    server,
    auth,
    redis: parsed.redis,
    admin: { token: parsed.admin.token, demoMode: parsed.admin.demoMode },
    upstreams,
    routes,
    sourcePath,
  };
}

function deepFreeze<T>(value: T): T {
  if (value instanceof Map) {
    for (const entry of value.values()) deepFreeze(entry);
    return value;
  }
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}
