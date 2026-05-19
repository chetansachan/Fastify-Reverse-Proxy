import { systemClock, type Clock } from '../shared/clock.js';
import type { UpstreamConfig } from '../config/types.js';
import { Upstream, type UpstreamSnapshot } from './upstream.js';
import type { UpstreamName } from '../shared/brand.js';

export interface GatewayHealthSnapshot {
  status: 'ok' | 'degraded' | 'down';
  upstreams: Record<string, UpstreamSnapshot>;
}

export class UpstreamRegistry {
  private readonly upstreams: Map<string, Upstream>;

  constructor(configs: Iterable<UpstreamConfig>, clock: Clock = systemClock) {
    this.upstreams = new Map();
    for (const config of configs) {
      this.upstreams.set(config.name, new Upstream(config, clock));
    }
  }

  get(name: UpstreamName | string): Upstream | undefined {
    return this.upstreams.get(name);
  }

  getOrThrow(name: UpstreamName | string): Upstream {
    const upstream = this.upstreams.get(name);
    if (!upstream) {
      throw new Error(`unknown upstream "${name}"`);
    }
    return upstream;
  }

  all(): Upstream[] {
    return [...this.upstreams.values()];
  }

  instances(): Upstream['instances'] {
    return this.all().flatMap((upstream) => upstream.instances);
  }

  snapshot(): GatewayHealthSnapshot {
    const upstreams: Record<string, UpstreamSnapshot> = {};
    let allOk = true;
    let anyUsable = false;
    for (const upstream of this.upstreams.values()) {
      const snapshot = upstream.snapshot();
      upstreams[upstream.name] = snapshot;
      if (snapshot.status === 'degraded') allOk = false;
      if (snapshot.status === 'down') allOk = false;
      if (snapshot.status !== 'down') anyUsable = true;
    }
    const total = this.upstreams.size;
    const status = total === 0 || !anyUsable ? 'down' : allOk ? 'ok' : 'degraded';
    return { status, upstreams };
  }
}
