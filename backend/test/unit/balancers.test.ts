import { describe, expect, it } from 'vitest';
import type { BalancerInstance, InstanceHealth } from '../../src/upstream/balancer/types.js';
import { LeastConnectionsBalancer } from '../../src/upstream/balancer/least-connections.js';
import { RoundRobinBalancer } from '../../src/upstream/balancer/round-robin.js';
import { WeightedBalancer } from '../../src/upstream/balancer/weighted.js';

interface FakeInstance extends BalancerInstance {
  health: InstanceHealth;
  inflight: number;
  usable: boolean;
}

function instance(id: string, overrides: Partial<FakeInstance> = {}): FakeInstance {
  return {
    id,
    url: `http://${id}.test`,
    weight: 1,
    health: 'healthy',
    inflight: 0,
    usable: true,
    isUsable() {
      return this.usable;
    },
    ...overrides,
  };
}

describe('balancers', () => {
  it('round robin distributes evenly and skips unusable instances', () => {
    const a = instance('a');
    const b = instance('b');
    const balancer = new RoundRobinBalancer();
    const picks = Array.from({ length: 10 }, () => balancer.pick([a, b])?.id);
    expect(picks.filter((id) => id === 'a')).toHaveLength(5);
    expect(picks.filter((id) => id === 'b')).toHaveLength(5);

    a.usable = false;
    const onlyB = Array.from({ length: 5 }, () => balancer.pick([a, b])?.id);
    expect(onlyB).toEqual(['b', 'b', 'b', 'b', 'b']);
  });

  it('round robin returns undefined when nothing is usable', () => {
    const balancer = new RoundRobinBalancer();
    expect(balancer.pick([])).toBeUndefined();
    expect(balancer.pick([instance('a', { usable: false })])).toBeUndefined();
  });

  it('least connections picks the instance with the fewest in-flight requests', () => {
    const a = instance('a', { inflight: 3 });
    const b = instance('b', { inflight: 1 });
    const c = instance('c', { inflight: 2 });
    const balancer = new LeastConnectionsBalancer();
    expect(balancer.pick([a, b, c])?.id).toBe('b');
    b.inflight = 9;
    expect(balancer.pick([a, b, c])?.id).toBe('c');
    c.usable = false;
    expect(balancer.pick([a, b, c])?.id).toBe('a');
  });

  it('weighted balancing respects weights', () => {
    const a = instance('a', { weight: 3 });
    const b = instance('b', { weight: 1 });
    const balancer = new WeightedBalancer();
    const picks = Array.from({ length: 8 }, () => balancer.pick([a, b])?.id);
    expect(picks.filter((id) => id === 'a')).toHaveLength(6);
    expect(picks.filter((id) => id === 'b')).toHaveLength(2);
  });

  it('weighted balancing skips unusable instances', () => {
    const a = instance('a', { weight: 9, usable: false });
    const b = instance('b', { weight: 1 });
    const balancer = new WeightedBalancer();
    expect(Array.from({ length: 4 }, () => balancer.pick([a, b])?.id)).toEqual(['b', 'b', 'b', 'b']);
  });
});
