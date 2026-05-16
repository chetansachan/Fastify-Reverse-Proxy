import { ConfigError } from './errors.js';
import type { GatewayConfig, RouteConfig } from './types.js';

const RESERVED_PREFIXES = ['/livez', '/readyz', '/health', '/metrics', '/admin'];
const ALLOWED_ALGORITHM = /^(RS|ES|PS)(256|384|512)$/;

export function validateConfig(config: GatewayConfig): void {
  const errors: string[] = [];

  if (typeof config.server.trustProxy === 'number') {
    errors.push(
      'server.trustProxy: numeric hop counts are not supported because a direct client could spoof enough X-Forwarded-For hops; use the trusted proxy addresses/CIDRs, or true only when the gateway is unreachable directly',
    );
  }

  validateAuth(config, errors);
  validateUpstreams(config, errors);
  validateRoutes(config, errors);

  if (errors.length > 0) {
    throw new ConfigError(errors);
  }
}

function validateAuth(config: GatewayConfig, errors: string[]): void {
  for (const algorithm of config.auth.algorithms) {
    if (!ALLOWED_ALGORITHM.test(algorithm)) {
      errors.push(`auth.algorithms: "${algorithm}" is not an asymmetric algorithm (use RS256, ES256, PS256, ...)`);
    }
  }
  if (config.auth.denylist.enabled && !config.auth.issuer) {
    errors.push('auth.denylist: the issuer is required to scope the denylist');
  }
}

function validateUpstreams(config: GatewayConfig, errors: string[]): void {
  for (const [name, upstream] of config.upstreams) {
    const label = `upstreams.${name}`;
    if (upstream.instances.length === 0) {
      errors.push(`${label}.instances: at least one instance is required`);
    }

    const urls = new Set<string>();
    for (const instance of upstream.instances) {
      let parsed: URL | null = null;
      try {
        parsed = new URL(instance.url);
      } catch {
        errors.push(`${label}.instances: "${instance.url}" is not a valid URL`);
      }
      if (parsed && parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        errors.push(`${label}.instances: "${instance.url}" must use http or https`);
      }
      if (parsed && (parsed.pathname !== '/' || parsed.search || parsed.hash)) {
        errors.push(`${label}.instances: "${instance.url}" must not include a path, query or fragment`);
      }
      if (urls.has(instance.url)) {
        errors.push(`${label}.instances: duplicate instance URL "${instance.url}"`);
      }
      urls.add(instance.url);
    }

    if (upstream.strategy === 'weighted' && upstream.instances.every((instance) => instance.weight === 1)) {
      errors.push(`${label}.strategy: "weighted" needs at least one instance weight different from 1`);
    }

    const { circuitBreaker, healthCheck, retries, timeouts } = upstream;
    if (circuitBreaker.windowMs <= 0) errors.push(`${label}.circuitBreaker.window: must be greater than 0`);
    if (circuitBreaker.openForMs <= 0) errors.push(`${label}.circuitBreaker.openFor: must be greater than 0`);
    if (healthCheck.intervalMs <= healthCheck.timeoutMs) {
      errors.push(`${label}.healthCheck: intervalMs (${healthCheck.intervalMs}) must exceed timeoutMs (${healthCheck.timeoutMs})`);
    }
    if (retries.max > 0 && retries.methods.length === 0) {
      errors.push(`${label}.retries.methods: at least one idempotent method is required when retries are enabled`);
    }
    for (const method of retries.methods) {
      if (method !== 'GET' && method !== 'HEAD') {
        errors.push(`${label}.retries.methods: ${method} is not safe to retry`);
      }
    }
    if (timeouts.bodyMs <= timeouts.headersMs) {
      errors.push(`${label}.timeouts.bodyMs: must be greater than headersMs`);
    }
  }
}

function validateRoutes(config: GatewayConfig, errors: string[]): void {
  const ids = new Set<string>();
  const routes: RouteConfig[] = [];

  for (const [index, route] of config.routes.entries()) {
    const label = `routes[${index}] (${route.id})`;

    if (ids.has(route.id)) {
      errors.push(`${label}: duplicate route id "${route.id}"`);
    }
    ids.add(route.id);

    if (!config.upstreams.has(route.upstream)) {
      errors.push(`${label}.upstream: unknown upstream "${route.upstream}"`);
    }

    if (route.prefix === '/' || route.prefix === '/*') {
      errors.push(`${label}.prefix: a catch-all prefix is not allowed because the admin endpoints share the server`);
    }

    for (const reserved of RESERVED_PREFIXES) {
      if (route.prefix === reserved || route.prefix.startsWith(`${reserved}/`)) {
        errors.push(`${label}.prefix: "${route.prefix}" collides with the reserved admin path "${reserved}"`);
      }
    }

    if (route.roles && route.auth !== 'required') {
      errors.push(`${label}.roles: roles require auth: required`);
    }

    if (route.rateLimit) {
      if (route.rateLimit.windowMs <= 0) {
        errors.push(`${label}.rateLimit.window: must be greater than 0`);
      }
      if (route.rateLimit.key === 'user' && route.auth === 'none') {
        errors.push(`${label}.rateLimit.key: "user" requires authentication on the route`);
      }
    }

    if (route.cache) {
      const cachesIdempotent = route.methods.includes('GET') || route.methods.includes('HEAD');
      if (!cachesIdempotent) {
        errors.push(`${label}.cache: caching requires GET or HEAD to be routed`);
      }
      if (route.cache.ttlMs <= 0) {
        errors.push(`${label}.cache.ttl: must be greater than 0`);
      }
      if (route.cache.maxBodyBytes <= 0) {
        errors.push(`${label}.cache.maxBodyBytes: must be greater than 0`);
      }
      if (route.cache.vary.includes('none') && route.cache.vary.length > 1) {
        errors.push(`${label}.cache.vary: "none" cannot be combined with other values`);
      }
      if (route.cache.vary.includes('user') && route.auth === 'none') {
        errors.push(`${label}.cache.vary: varies on "user" but the route does not authenticate`);
      }
    }

    if (route.timeoutMs !== null && route.timeoutMs <= 0) {
      errors.push(`${label}.timeoutMs: must be greater than 0`);
    }

    routes.push(route);
  }

  for (let i = 0; i < routes.length; i += 1) {
    for (let j = i + 1; j < routes.length; j += 1) {
      const a = routes[i]!;
      const b = routes[j]!;
      if (a.prefix === b.prefix) {
        errors.push(`routes: "${a.id}" and "${b.id}" share the prefix "${a.prefix}"`);
      } else if (isSegmentPrefix(a.prefix, b.prefix) || isSegmentPrefix(b.prefix, a.prefix)) {
        errors.push(`routes: "${a.id}" (${a.prefix}) and "${b.id}" (${b.prefix}) have overlapping prefixes`);
      }
    }
  }
}

function isSegmentPrefix(candidate: string, other: string): boolean {
  return other.startsWith(`${candidate}/`);
}
