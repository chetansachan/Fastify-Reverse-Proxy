export type InstanceHealth = 'healthy' | 'unhealthy' | 'unknown';
export type CircuitState = 'closed' | 'open' | 'half_open';

export interface InstanceSnapshot {
  url: string;
  health: InstanceHealth;
  circuit: string;
  inflight: number;
  lastCheckMs: number | null;
  lastError: string | null;
}

export interface UpstreamSnapshot {
  name: string;
  status: 'ok' | 'degraded' | 'down';
  instances: InstanceSnapshot[];
}

export interface UpstreamsSnapshot {
  status: 'ok' | 'degraded' | 'down';
  upstreams: Record<string, UpstreamSnapshot>;
}

export interface HealthSnapshot {
  status: 'ok' | 'degraded' | 'down';
  redis: 'ok' | 'down';
  uptimeSec: number;
  upstreams: Record<string, UpstreamSnapshot>;
}

export interface RateLimitView {
  max: number;
  windowMs: number;
  key: 'ip' | 'user' | 'user-or-ip';
}

export interface CacheView {
  ttlMs: number;
  staleIfErrorMs: number;
  vary: string[];
  maxBodyBytes: number;
  invalidateOnWrite: boolean;
  cacheableStatuses: number[];
}

export interface RouteView {
  id: string;
  prefix: string;
  upstream: string;
  methods: string[];
  auth: 'none' | 'optional' | 'required';
  roles: string[] | null;
  rateLimit: RateLimitView | null;
  cache: CacheView | null;
  bodyLimitBytes: number | null;
  timeoutMs: number | null;
  stripPrefix: boolean;
  addPrefix: string | null;
}

export interface UpstreamConfigView {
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
    windowMs: number;
    minRequests: number;
    failureRate: number;
    openForMs: number;
    halfOpenProbes: number;
  };
  retries: { max: number; methods: string[] };
}

export interface GatewayConfigView {
  sourcePath: string | null;
  server: {
    port: number;
    host: string;
    trustProxy: boolean | string;
    globalRateLimit: { max: number; windowMs: number };
    requestTimeoutMs: number;
    keepAliveTimeoutMs: number;
    headersTimeoutMs: number;
    bodyLimitBytes: number;
    drainDelayMs: number;
  };
  auth: {
    issuer: string;
    audience: string;
    algorithms: string[];
    clockToleranceSec: number;
    denylist: { enabled: boolean; failClosed: boolean };
    forwardAuthorization: boolean;
    jwksConfigured: boolean;
  };
  redis: { keyPrefix: string; url: string };
  admin: { demoMode: boolean; tokenRequired: boolean };
  upstreams: Record<string, UpstreamConfigView>;
  routes: RouteView[];
}

export interface RequestEvent {
  ts: number;
  reqId: string;
  method: string;
  route: string;
  path: string;
  status: number;
  durationMs: number;
  upstream: string | null;
  instance: string | null;
  cache: 'HIT' | 'MISS' | 'BYPASS' | 'STALE' | null;
  userIdHash: string | null;
  retries: number;
  gatewayError: boolean;
}

export interface ChaosTarget {
  upstream: string;
  url: string;
  chaos?: { failRate?: number; latencyMs?: number; down?: boolean } | null;
}

export interface ChaosResponse {
  enabled: boolean;
  instances: ChaosTarget[];
}

export interface CircuitTransition {
  id: string;
  at: number;
  upstream: string;
  instance: string;
  kind: 'circuit' | 'health';
  from: string;
  to: string;
}
