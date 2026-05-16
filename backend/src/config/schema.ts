import { Type, type Static } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';

export const Duration = Type.String({ pattern: '^\\d+(ms|s|m|h)$' });
export const Size = Type.String({ pattern: '^\\d+(B|KB|MB|GB|KiB|MiB|GiB)$' });

export const HttpMethodSchema = Type.Union([
  Type.Literal('GET'),
  Type.Literal('HEAD'),
  Type.Literal('POST'),
  Type.Literal('PUT'),
  Type.Literal('PATCH'),
  Type.Literal('DELETE'),
  Type.Literal('OPTIONS'),
]);

export const RateLimitKeySchema = Type.Union([
  Type.Literal('ip'),
  Type.Literal('user'),
  Type.Literal('user-or-ip'),
]);

export const AuthModeSchema = Type.Union([
  Type.Literal('none'),
  Type.Literal('optional'),
  Type.Literal('required'),
]);

export const StrategySchema = Type.Union([
  Type.Literal('round_robin'),
  Type.Literal('least_connections'),
  Type.Literal('weighted'),
]);

export const RateLimitSchema = Type.Object({
  max: Type.Integer({ minimum: 1 }),
  window: Duration,
  key: RateLimitKeySchema,
});

export const CacheSchema = Type.Object({
  ttl: Duration,
  staleIfError: Type.Optional(Duration),
  vary: Type.Array(Type.String({ minLength: 1 })),
  maxBodyBytes: Size,
  invalidateOnWrite: Type.Boolean(),
  cacheableStatuses: Type.Array(Type.Integer({ minimum: 100, maximum: 599 })),
});

export const RouteSchema = Type.Object({
  id: Type.String({ pattern: '^[a-z0-9][a-z0-9-]*$' }),
  prefix: Type.String({ pattern: '^/(?:[A-Za-z0-9._~-]+(?:/[A-Za-z0-9._~-]+)*)?$' }),
  upstream: Type.String({ minLength: 1 }),
  methods: Type.Array(HttpMethodSchema, { minItems: 1, uniqueItems: true }),
  auth: AuthModeSchema,
  roles: Type.Union([Type.Array(Type.String({ minLength: 1 })), Type.Null()]),
  rateLimit: Type.Union([RateLimitSchema, Type.Null()]),
  cache: Type.Union([CacheSchema, Type.Null()]),
  bodyLimit: Type.Union([Size, Type.Null()]),
  timeoutMs: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
  stripPrefix: Type.Boolean(),
  addPrefix: Type.Union([Type.String({ pattern: '^/(?:[A-Za-z0-9._~-]+(?:/[A-Za-z0-9._~-]+)*)?$' }), Type.Null()]),
});

export const InstanceSchema = Type.Object({
  url: Type.String({ pattern: '^https?://[^\\s]+$' }),
  weight: Type.Integer({ minimum: 1 }),
});

export const TimeoutsSchema = Type.Object({
  connectMs: Type.Integer({ minimum: 1 }),
  headersMs: Type.Integer({ minimum: 1 }),
  bodyMs: Type.Integer({ minimum: 1 }),
});

export const HealthCheckSchema = Type.Object({
  path: Type.String({ pattern: '^/' }),
  intervalMs: Type.Integer({ minimum: 1 }),
  timeoutMs: Type.Integer({ minimum: 1 }),
  unhealthyThreshold: Type.Integer({ minimum: 1 }),
  healthyThreshold: Type.Integer({ minimum: 1 }),
});

export const CircuitBreakerSchema = Type.Object({
  window: Duration,
  minRequests: Type.Integer({ minimum: 1 }),
  failureRate: Type.Number({ minimum: 0, maximum: 1 }),
  openFor: Duration,
  halfOpenProbes: Type.Integer({ minimum: 1 }),
});

export const RetrySchema = Type.Object({
  max: Type.Integer({ minimum: 0, maximum: 5 }),
  methods: Type.Array(HttpMethodSchema),
});

export const UpstreamSchema = Type.Object({
  strategy: StrategySchema,
  instances: Type.Array(InstanceSchema, { minItems: 1 }),
  timeouts: TimeoutsSchema,
  healthCheck: HealthCheckSchema,
  circuitBreaker: CircuitBreakerSchema,
  retries: RetrySchema,
});

export const ServerSchema = Type.Object({
  port: Type.Integer({ minimum: 1, maximum: 65535 }),
  host: Type.String({ minLength: 1 }),
  trustProxy: Type.Union([Type.Boolean(), Type.Integer({ minimum: 0 }), Type.String({ minLength: 1 })]),
  globalRateLimit: Type.Object({
    max: Type.Integer({ minimum: 1 }),
    window: Duration,
  }),
  requestTimeoutMs: Type.Integer({ minimum: 1 }),
  keepAliveTimeoutMs: Type.Integer({ minimum: 1 }),
  headersTimeoutMs: Type.Integer({ minimum: 1 }),
  bodyLimit: Size,
  drainDelayMs: Type.Integer({ minimum: 0 }),
  cors: Type.Object({
    origins: Type.Array(Type.String()),
    credentials: Type.Boolean(),
  }),
  underPressure: Type.Object({
    maxEventLoopDelayMs: Type.Integer({ minimum: 1 }),
    maxHeapUsedBytes: Type.Integer({ minimum: 1 }),
    maxRssBytes: Type.Integer({ minimum: 1 }),
    retryAfterSec: Type.Integer({ minimum: 1 }),
  }),
});

export const AuthSchema = Type.Object({
  issuer: Type.String({ minLength: 1 }),
  audience: Type.String({ minLength: 1 }),
  jwks: Type.String({ pattern: '^https?://[^\\s]+$' }),
  algorithms: Type.Array(Type.String({ minLength: 1 }), { minItems: 1 }),
  clockToleranceSec: Type.Integer({ minimum: 0 }),
  denylist: Type.Object({
    enabled: Type.Boolean(),
    failClosed: Type.Boolean(),
  }),
  forwardAuthorization: Type.Boolean(),
});

export const RedisSchema = Type.Object({
  url: Type.String({ minLength: 1 }),
  keyPrefix: Type.String({ minLength: 1 }),
});

export const AdminSchema = Type.Object({
  token: Type.Union([Type.String({ minLength: 1 }), Type.Null()]),
  demoMode: Type.Boolean(),
});

export const ConfigSchema = Type.Object({
  server: ServerSchema,
  auth: AuthSchema,
  redis: RedisSchema,
  admin: AdminSchema,
  upstreams: Type.Record(Type.String({ minLength: 1 }), UpstreamSchema),
  routes: Type.Array(RouteSchema, { minItems: 1 }),
});

export type ValidatedConfig = Static<typeof ConfigSchema>;

export function schemaErrors(value: unknown): string[] {
  const leaves: { path: string; message: string }[] = [];
  collectLeafErrors(Value.Errors(ConfigSchema, value), leaves);
  const errors = leaves.length > 0 ? leaves : [...Value.Errors(ConfigSchema, value)].map((error) => ({
    path: error.path,
    message: error.message,
  }));

  return errors.map((error) => {
    const path = error.path === '' ? '(root)' : error.path.replace(/^\//, '').replace(/\//g, '.');
    return `${path}: ${error.message}`;
  });
}

function collectLeafErrors(
  iterator: Iterable<{ path: string; message: string; errors: Iterable<{ path: string; message: string; errors: unknown }>[] }>,
  out: { path: string; message: string }[],
): void {
  for (const error of iterator) {
    const nested = error.errors.flatMap((child) => [...child]);
    if (nested.length > 0) {
      collectLeafErrors(nested as never, out);
    } else {
      out.push({ path: error.path, message: error.message });
    }
  }
}

export function checkSchema(value: unknown): boolean {
  return Value.Check(ConfigSchema, value);
}
