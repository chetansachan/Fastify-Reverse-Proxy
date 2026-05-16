import type { RouteId, UpstreamName } from '../shared/brand.js';

export type HttpMethod = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS';
export type AuthMode = 'none' | 'optional' | 'required';
export type RateLimitKey = 'ip' | 'user' | 'user-or-ip';
export type BalancingStrategy = 'round_robin' | 'least_connections' | 'weighted';
export type VaryKey = 'user' | 'accept' | 'accept-encoding' | 'none' | (string & {});

export interface RawRateLimitConfig {
  max: number;
  window: string;
  key?: RateLimitKey;
}

export interface RawCacheConfig {
  ttl: string;
  staleIfError?: string;
  vary?: VaryKey[];
  maxBodyBytes?: string;
  invalidateOnWrite?: boolean;
  cacheableStatuses?: number[];
}

export interface RawRouteConfig {
  id: string;
  prefix: string;
  upstream: string;
  methods?: HttpMethod[];
  auth?: AuthMode;
  roles?: string[];
  rateLimit?: RawRateLimitConfig;
  cache?: RawCacheConfig;
  bodyLimit?: string;
  timeoutMs?: number;
  stripPrefix?: boolean;
  addPrefix?: string;
}

export interface RawInstanceConfig {
  url: string;
  weight?: number;
}

export interface RawUpstreamConfig {
  strategy?: BalancingStrategy;
  instances: RawInstanceConfig[];
  timeouts?: {
    connectMs?: number;
    headersMs?: number;
    bodyMs?: number;
  };
  healthCheck?: {
    path?: string;
    intervalMs?: number;
    timeoutMs?: number;
    unhealthyThreshold?: number;
    healthyThreshold?: number;
  };
  circuitBreaker?: {
    window?: string;
    minRequests?: number;
    failureRate?: number;
    openFor?: string;
    halfOpenProbes?: number;
  };
  retries?: {
    max?: number;
    methods?: HttpMethod[];
  };
}

export interface RawServerConfig {
  port?: number;
  host?: string;
  trustProxy?: boolean | number | string;
  globalRateLimit?: { max: number; window: string };
  requestTimeoutMs?: number;
  keepAliveTimeoutMs?: number;
  headersTimeoutMs?: number;
  bodyLimit?: string;
  drainDelayMs?: number;
  cors?: { origins?: string[]; credentials?: boolean };
  underPressure?: {
    maxEventLoopDelayMs?: number;
    maxHeapUsedBytes?: number;
    maxRssBytes?: number;
    retryAfterSec?: number;
  };
}

export interface RawAuthConfig {
  issuer: string;
  audience: string;
  jwks: string;
  algorithms?: string[];
  clockToleranceSec?: number;
  denylist?: { enabled?: boolean; failClosed?: boolean };
  forwardAuthorization?: boolean;
}

export interface RawConfig {
  server?: RawServerConfig;
  auth: RawAuthConfig;
  redis?: { url?: string; keyPrefix?: string };
  admin?: { token?: string; demoMode?: boolean };
  upstreams: Record<string, RawUpstreamConfig>;
  routes: RawRouteConfig[];
}

export interface RateLimitConfig {
  max: number;
  windowMs: number;
  key: RateLimitKey;
}

export interface CacheConfig {
  ttlMs: number;
  staleIfErrorMs: number;
  vary: VaryKey[];
  maxBodyBytes: number;
  invalidateOnWrite: boolean;
  cacheableStatuses: number[];
}

export interface RouteConfig {
  readonly id: RouteId;
  readonly prefix: string;
  readonly upstream: UpstreamName;
  readonly methods: readonly HttpMethod[];
  readonly auth: AuthMode;
  readonly roles: readonly string[] | null;
  readonly rateLimit: RateLimitConfig | null;
  readonly cache: CacheConfig | null;
  readonly bodyLimitBytes: number | null;
  readonly timeoutMs: number | null;
  readonly stripPrefix: boolean;
  readonly addPrefix: string | null;
}

export interface InstanceConfig {
  readonly url: string;
  readonly weight: number;
}

export interface TimeoutConfig {
  readonly connectMs: number;
  readonly headersMs: number;
  readonly bodyMs: number;
}

export interface HealthCheckConfig {
  readonly path: string;
  readonly intervalMs: number;
  readonly timeoutMs: number;
  readonly unhealthyThreshold: number;
  readonly healthyThreshold: number;
}

export interface CircuitBreakerConfig {
  readonly windowMs: number;
  readonly minRequests: number;
  readonly failureRate: number;
  readonly openForMs: number;
  readonly halfOpenProbes: number;
}

export interface RetryConfig {
  readonly max: number;
  readonly methods: readonly HttpMethod[];
}

export interface UpstreamConfig {
  readonly name: UpstreamName;
  readonly strategy: BalancingStrategy;
  readonly instances: readonly InstanceConfig[];
  readonly timeouts: TimeoutConfig;
  readonly healthCheck: HealthCheckConfig;
  readonly circuitBreaker: CircuitBreakerConfig;
  readonly retries: RetryConfig;
}

export interface ServerConfig {
  readonly port: number;
  readonly host: string;
  readonly trustProxy: boolean | string;
  readonly globalRateLimit: { readonly max: number; readonly windowMs: number };
  readonly requestTimeoutMs: number;
  readonly keepAliveTimeoutMs: number;
  readonly headersTimeoutMs: number;
  readonly bodyLimitBytes: number;
  readonly drainDelayMs: number;
  readonly cors: { readonly origins: readonly string[]; readonly credentials: boolean };
  readonly underPressure: {
    readonly maxEventLoopDelayMs: number;
    readonly maxHeapUsedBytes: number;
    readonly maxRssBytes: number;
    readonly retryAfterSec: number;
  };
}

export interface AuthConfig {
  readonly issuer: string;
  readonly audience: string;
  readonly jwksUrl: string;
  readonly algorithms: readonly string[];
  readonly clockToleranceSec: number;
  readonly denylist: { readonly enabled: boolean; readonly failClosed: boolean };
  readonly forwardAuthorization: boolean;
}

export interface RedisConfig {
  readonly url: string;
  readonly keyPrefix: string;
}

export interface GatewayConfig {
  readonly server: ServerConfig;
  readonly auth: AuthConfig;
  readonly redis: RedisConfig;
  readonly admin: { readonly token: string | null; readonly demoMode: boolean };
  readonly upstreams: ReadonlyMap<UpstreamName, UpstreamConfig>;
  readonly routes: readonly RouteConfig[];
  readonly sourcePath: string | null;
}

export interface AccessClaims {
  sub: string;
  iss?: string;
  aud?: string | string[];
  exp?: number;
  iat?: number;
  nbf?: number;
  jti?: string;
  roles?: string[];
  scope?: string;
  email?: string;
  [claim: string]: unknown;
}
