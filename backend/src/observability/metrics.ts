// [fastify-proxy]: draft implementation v1
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client';
import type { CacheStatus } from '../gateway/context.js';
import type { UpstreamRegistry } from '../upstream/registry.js';

const DURATION_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

export class Metrics {
  readonly registry = new Registry();

  readonly requestsTotal = new Counter({
    name: 'gateway_requests_total',
    help: 'Total requests handled by the gateway',
    labelNames: ['route', 'upstream', 'status_class', 'cache'] as const,
    registers: [this.registry],
  });

  readonly requestDuration = new Histogram({
    name: 'gateway_request_duration_seconds',
    help: 'Gateway request duration in seconds',
    labelNames: ['route'] as const,
    buckets: DURATION_BUCKETS,
    registers: [this.registry],
  });

  readonly upstreamDuration = new Histogram({
    name: 'gateway_upstream_duration_seconds',
    help: 'Upstream request duration in seconds',
    labelNames: ['upstream', 'instance'] as const,
    buckets: DURATION_BUCKETS,
    registers: [this.registry],
  });

  readonly circuitState = new Gauge({
    name: 'gateway_circuit_state',
    help: 'Circuit breaker state (0 closed, 1 half open, 2 open)',
    labelNames: ['upstream', 'instance'] as const,
    registers: [this.registry],
  });

  readonly upstreamHealthy = new Gauge({
    name: 'gateway_upstream_healthy',
    help: 'Whether the upstream instance is healthy (1) or not (0)',
    labelNames: ['upstream', 'instance'] as const,
    registers: [this.registry],
  });

  readonly rateLimitedTotal = new Counter({
    name: 'gateway_rate_limited_total',
    help: 'Requests rejected by a rate limiter',
    labelNames: ['route', 'tier'] as const,
    registers: [this.registry],
  });

  readonly cacheEvents = new Counter({
    name: 'gateway_cache_events_total',
    help: 'Cache outcomes',
    labelNames: ['route', 'result'] as const,
    registers: [this.registry],
  });

  readonly inflightRequests = new Gauge({
    name: 'gateway_inflight_requests',
    help: 'In-flight requests per upstream',
    labelNames: ['upstream'] as const,
    registers: [this.registry],
  });

  readonly loadShedTotal = new Counter({
    name: 'gateway_load_shed_total',
    help: 'Requests shed by the gateway',
    labelNames: ['reason'] as const,
    registers: [this.registry],
  });

  readonly retriesTotal = new Counter({
    name: 'gateway_retries_total',
    help: 'Upstream retries performed',
    labelNames: ['upstream'] as const,
    registers: [this.registry],
  });

  constructor() {
    collectDefaultMetrics({ register: this.registry });
  }

  observeRequest(
    route: string,
    upstream: string,
    statusCode: number,
    cache: CacheStatus | null,
    durationMs: number,
  ): void {
    const statusClass = `${Math.floor(statusCode / 100)}xx`;
    this.requestsTotal.inc({ route, upstream, status_class: statusClass, cache: cache ?? 'NONE' });
    this.requestDuration.observe({ route }, durationMs / 1000);
  }

  observeUpstream(upstream: string, instance: string, durationMs: number): void {
    this.upstreamDuration.observe({ upstream, instance }, durationMs / 1000);
  }

  recordCache(route: string, result: CacheStatus): void {
    this.cacheEvents.inc({ route, result });
  }

  recordRateLimited(route: string, tier: string): void {
    this.rateLimitedTotal.inc({ route, tier });
  }

  recordLoadShed(reason: string): void {
    this.loadShedTotal.inc({ reason });
  }

  recordRetry(upstream: string): void {
    this.retriesTotal.inc({ upstream });
  }

  syncUpstreams(registry: UpstreamRegistry): void {
    for (const upstream of registry.all()) {
      let inflight = 0;
      for (const instance of upstream.instances) {
        inflight += instance.inflight;
        const state = instance.breaker.state;
        const value = state === 'closed' ? 0 : state === 'half_open' ? 1 : 2;
        this.circuitState.set({ upstream: upstream.name, instance: instance.url }, value);
        this.upstreamHealthy.set(
          { upstream: upstream.name, instance: instance.url },
          instance.health === 'unhealthy' ? 0 : 1,
        );
      }
      this.inflightRequests.set({ upstream: upstream.name }, inflight);
    }
  }

  async render(): Promise<string> {
    return this.registry.metrics();
  }
}
