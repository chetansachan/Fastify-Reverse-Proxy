// [fastify-proxy]: draft implementation v1
import type { Balancer, BalancerInstance } from './types.js';

export class LeastConnectionsBalancer implements Balancer {
  readonly strategy = 'least_connections' as const;

  pick(instances: readonly BalancerInstance[]): BalancerInstance | undefined {
    let best: BalancerInstance | undefined;
    for (const instance of instances) {
      if (!instance.isUsable()) continue;
      if (!best || instance.inflight < best.inflight) {
        best = instance;
      }
    }
    return best;
  }
}
