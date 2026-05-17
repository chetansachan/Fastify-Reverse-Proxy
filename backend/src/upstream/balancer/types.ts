import type { BalancingStrategy } from '../../config/types.js';

export type InstanceHealth = 'healthy' | 'unhealthy' | 'unknown';

export interface BalancerInstance {
  readonly id: string;
  readonly url: string;
  readonly weight: number;
  readonly health: InstanceHealth;
  readonly inflight: number;
  isUsable(): boolean;
}

export interface Balancer {
  readonly strategy: BalancingStrategy;
  pick(instances: readonly BalancerInstance[]): BalancerInstance | undefined;
}

export function usableInstances(instances: readonly BalancerInstance[]): BalancerInstance[] {
  return instances.filter((instance) => instance.isUsable());
}
