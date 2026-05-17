import type { Balancer, BalancerInstance } from './types.js';

export class RoundRobinBalancer implements Balancer {
  readonly strategy = 'round_robin' as const;
  private cursor = 0;

  pick(instances: readonly BalancerInstance[]): BalancerInstance | undefined {
    if (instances.length === 0) return undefined;
    const start = this.cursor % instances.length;
    this.cursor = (this.cursor + 1) % Number.MAX_SAFE_INTEGER;
    for (let offset = 0; offset < instances.length; offset += 1) {
      const candidate = instances[(start + offset) % instances.length]!;
      if (candidate.isUsable()) return candidate;
    }
    return undefined;
  }
}
