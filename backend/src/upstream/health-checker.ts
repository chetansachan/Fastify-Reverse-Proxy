// [fastify-proxy]: draft implementation v1
import { request } from 'undici';
import { systemClock, type Clock } from '../shared/clock.js';
import type { UpstreamRegistry } from './registry.js';
import type { UpstreamInstance } from './instance.js';

export interface HealthCheckerOptions {
  clock?: Clock;
  random?: () => number;
  onTransition?: (instance: UpstreamInstance, healthy: boolean) => void;
}

export async function probeInstance(
  instance: UpstreamInstance,
  path: string,
  timeoutMs: number,
  clock: Clock = systemClock,
): Promise<boolean> {
  const started = clock();
  try {
    const response = await request(`${instance.url}${path}`, {
      method: 'GET',
      headersTimeout: timeoutMs,
      bodyTimeout: timeoutMs,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const latency = clock() - started;
    await response.body.dump();
    if (response.statusCode >= 200 && response.statusCode < 300) {
      instance.recordProbeSuccess(latency);
      return true;
    }
    instance.recordProbeFailure(`HTTP ${response.statusCode}`, latency);
    return false;
  } catch (error) {
    const latency = clock() - started;
    const code = (error as NodeJS.ErrnoException).code ?? (error as Error).name ?? 'ERROR';
    instance.recordProbeFailure(code, latency);
    return false;
  }
}

export class HealthChecker {
  private readonly registry: UpstreamRegistry;
  private readonly clock: Clock;
  private readonly random: () => number;
  private readonly onTransition: HealthCheckerOptions['onTransition'];
  private readonly timers = new Set<NodeJS.Timeout>();
  private running = false;
  private initialRoundComplete = false;

  constructor(registry: UpstreamRegistry, options: HealthCheckerOptions = {}) {
    this.registry = registry;
    this.clock = options.clock ?? systemClock;
    this.random = options.random ?? Math.random;
    this.onTransition = options.onTransition;
  }

  get hasCompletedInitialRound(): boolean {
    return this.initialRoundComplete;
  }

  async checkAll(): Promise<void> {
    const jobs: Promise<void>[] = [];
    for (const upstream of this.registry.all()) {
      for (const instance of upstream.instances) {
        jobs.push(this.checkInstance(instance, upstream.config.healthCheck));
      }
    }
    await Promise.all(jobs);
    this.initialRoundComplete = true;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    for (const upstream of this.registry.all()) {
      for (const instance of upstream.instances) {
        this.schedule(instance, upstream.config.healthCheck);
      }
    }
  }

  stop(): void {
    this.running = false;
    for (const timer of this.timers) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }

  private async checkInstance(
    instance: UpstreamInstance,
    config: { path: string; timeoutMs: number },
  ): Promise<void> {
    const wasHealthy = instance.health === 'healthy';
    await probeInstance(instance, config.path, config.timeoutMs, this.clock);
    if (wasHealthy !== (instance.health === 'healthy') && this.onTransition) {
      this.onTransition(instance, instance.health === 'healthy');
    }
  }

  private schedule(instance: UpstreamInstance, config: { path: string; timeoutMs: number; intervalMs: number }): void {
    const jitter = 0.9 + this.random() * 0.2;
    const delay = Math.max(1, Math.round(config.intervalMs * jitter));
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      void this.checkInstance(instance, config).finally(() => {
        if (this.running) this.schedule(instance, config);
      });
    }, delay);
    timer.unref?.();
    this.timers.add(timer);
  }
}
