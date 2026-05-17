import type { Balancer, BalancerInstance } from './types.js';

export class WeightedBalancer implements Balancer {
  readonly strategy = 'weighted' as const;
  private readonly currentWeights = new Map<string, number>();

  pick(instances: readonly BalancerInstance[]): BalancerInstance | undefined {
    let total = 0;
    let best: BalancerInstance | undefined;
    let bestWeight = Number.NEGATIVE_INFINITY;

    for (const instance of instances) {
      if (!instance.isUsable()) continue;
      const current = (this.currentWeights.get(instance.id) ?? 0) + instance.weight;
      this.currentWeights.set(instance.id, current);
      total += instance.weight;
      if (current > bestWeight) {
        bestWeight = current;
        best = instance;
      }
    }

    if (!best) return undefined;
    this.currentWeights.set(best.id, (this.currentWeights.get(best.id) ?? 0) - total);
    return best;
  }
}
