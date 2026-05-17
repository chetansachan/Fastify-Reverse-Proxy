import type { CircuitBreakerOptions } from './circuit-breaker.js';
import { CircuitBreaker } from './circuit-breaker.js';
import type { BalancerInstance, InstanceHealth } from './balancer/types.js';

export interface InstanceSnapshot {
  url: string;
  health: InstanceHealth;
  circuit: string;
  inflight: number;
  lastCheckMs: number | null;
  lastError: string | null;
}

export interface InstanceOptions {
  upstreamName: string;
  url: string;
  weight: number;
  healthyThreshold: number;
  unhealthyThreshold: number;
  breaker: CircuitBreakerOptions;
}

export class UpstreamInstance implements BalancerInstance {
  readonly id: string;
  readonly url: string;
  readonly weight: number;
  readonly breaker: CircuitBreaker;
  readonly healthyThreshold: number;
  readonly unhealthyThreshold: number;

  health: InstanceHealth = 'unknown';
  inflight = 0;
  lastCheckMs: number | null = null;
  lastError: string | null = null;

  private probeSuccesses = 0;
  private probeFailures = 0;

  constructor(options: InstanceOptions) {
    this.id = `${options.upstreamName}#${options.url}`;
    this.url = options.url;
    this.weight = options.weight;
    this.healthyThreshold = options.healthyThreshold;
    this.unhealthyThreshold = options.unhealthyThreshold;
    this.breaker = new CircuitBreaker(options.breaker);
  }

  isUsable(): boolean {
    return this.health !== 'unhealthy' && this.breaker.allow();
  }

  acquire(): void {
    this.inflight += 1;
    this.breaker.acquire();
  }

  release(): void {
    this.inflight = Math.max(0, this.inflight - 1);
    this.breaker.release();
  }

  recordProbeSuccess(latencyMs: number): boolean {
    const wasHealthy = this.health === 'healthy';
    this.probeSuccesses += 1;
    this.probeFailures = 0;
    this.lastCheckMs = Math.round(latencyMs);
    this.lastError = null;
    if (this.probeSuccesses >= this.healthyThreshold) {
      this.health = 'healthy';
    }
    return !wasHealthy && this.health === 'healthy';
  }

  recordProbeFailure(error: string, latencyMs: number): boolean {
    const wasUnhealthy = this.health === 'unhealthy';
    this.probeFailures += 1;
    this.probeSuccesses = 0;
    this.lastCheckMs = Math.round(latencyMs);
    this.lastError = error;
    if (this.probeFailures >= this.unhealthyThreshold) {
      this.health = 'unhealthy';
    }
    return !wasUnhealthy && this.health === 'unhealthy';
  }

  snapshot(): InstanceSnapshot {
    return {
      url: this.url,
      health: this.health,
      circuit: this.breaker.state,
      inflight: this.inflight,
      lastCheckMs: this.lastCheckMs,
      lastError: this.lastError,
    };
  }
}
