import { systemClock, type Clock } from '../shared/clock.js';
import type { BalancingStrategy, UpstreamConfig } from '../config/types.js';
import type { Balancer } from './balancer/types.js';
import { LeastConnectionsBalancer } from './balancer/least-connections.js';
import { RoundRobinBalancer } from './balancer/round-robin.js';
import { WeightedBalancer } from './balancer/weighted.js';
import { UpstreamInstance } from './instance.js';

export type PickFailureReason = 'no_instances' | 'all_unhealthy' | 'all_circuits_open';

export type PickResult =
  | { ok: true; instance: UpstreamInstance }
  | { ok: false; reason: PickFailureReason };

export interface UpstreamSnapshot {
  name: string;
  status: 'ok' | 'degraded' | 'down';
  instances: ReturnType<UpstreamInstance['snapshot']>[];
}

export function createBalancer(strategy: BalancingStrategy): Balancer {
  switch (strategy) {
    case 'least_connections':
      return new LeastConnectionsBalancer();
    case 'weighted':
      return new WeightedBalancer();
    case 'round_robin':
    default:
      return new RoundRobinBalancer();
  }
}

export class Upstream {
  readonly name: UpstreamConfig['name'];
  readonly instances: readonly UpstreamInstance[];
  readonly config: UpstreamConfig;
  readonly balancer: Balancer;

  constructor(config: UpstreamConfig, clock: Clock = systemClock) {
    this.name = config.name;
    this.config = config;
    this.balancer = createBalancer(config.strategy);
    this.instances = config.instances.map(
      (instance) =>
        new UpstreamInstance({
          upstreamName: config.name,
          url: instance.url,
          weight: instance.weight,
          healthyThreshold: config.healthCheck.healthyThreshold,
          unhealthyThreshold: config.healthCheck.unhealthyThreshold,
          breaker: { ...config.circuitBreaker, clock },
        }),
    );
  }

  pick(): PickResult {
    if (this.instances.length === 0) {
      return { ok: false, reason: 'no_instances' };
    }
    if (this.instances.every((instance) => instance.health === 'unhealthy')) {
      return { ok: false, reason: 'all_unhealthy' };
    }
    if (this.instances.every((instance) => !instance.isUsable())) {
      return { ok: false, reason: 'all_circuits_open' };
    }
    const instance = this.balancer.pick(this.instances);
    if (!instance) {
      return { ok: false, reason: 'all_circuits_open' };
    }
    return { ok: true, instance: instance as UpstreamInstance };
  }

  snapshot(): UpstreamSnapshot {
    const instances = this.instances.map((instance) => instance.snapshot());
    const usable = this.instances.filter((instance) => instance.isUsable()).length;
    const status = usable === this.instances.length ? 'ok' : usable === 0 ? 'down' : 'degraded';
    return { name: this.name, status, instances };
  }
}
