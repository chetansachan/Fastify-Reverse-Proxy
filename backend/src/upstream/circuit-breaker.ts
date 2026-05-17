// [fastify-proxy]: draft implementation v1
import { systemClock, type Clock } from '../shared/clock.js';

export type CircuitState = 'closed' | 'open' | 'half_open';

export interface CircuitBreakerOptions {
  windowMs: number;
  minRequests: number;
  failureRate: number;
  openForMs: number;
  halfOpenProbes: number;
  clock?: Clock;
  random?: () => number;
}

export interface CircuitSnapshot {
  state: CircuitState;
  requestsInWindow: number;
  failuresInWindow: number;
  openUntil: number | null;
  tripCount: number;
}

interface WindowBucket {
  startMs: number;
  requests: number;
  failures: number;
}

const BUCKET_COUNT = 10;

export class CircuitBreaker {
  private readonly windowMs: number;
  private readonly minRequests: number;
  private readonly failureRate: number;
  private readonly openForMs: number;
  private readonly halfOpenProbes: number;
  private readonly clock: Clock;
  private readonly random: () => number;

  private readonly bucketMs: number;
  private readonly buckets: WindowBucket[] = [];

  private current: CircuitState = 'closed';
  private openUntil = 0;
  private tripCount = 0;
  private probeInFlight = 0;
  private probeSuccesses = 0;

  constructor(options: CircuitBreakerOptions) {
    this.windowMs = options.windowMs;
    this.minRequests = options.minRequests;
    this.failureRate = options.failureRate;
    this.openForMs = options.openForMs;
    this.halfOpenProbes = options.halfOpenProbes;
    this.clock = options.clock ?? systemClock;
    this.random = options.random ?? Math.random;
    this.bucketMs = Math.max(1, Math.floor(this.windowMs / BUCKET_COUNT));
    for (let i = 0; i < BUCKET_COUNT; i += 1) {
      this.buckets.push({ startMs: 0, requests: 0, failures: 0 });
    }
  }

  get state(): CircuitState {
    this.refresh();
    return this.current;
  }

  allow(): boolean {
    this.refresh();
    if (this.current === 'closed') return true;
    if (this.current === 'half_open') return this.probeInFlight < this.halfOpenProbes;
    return false;
  }

  acquire(): void {
    this.refresh();
    if (this.current === 'half_open') {
      this.probeInFlight += 1;
    }
  }

  release(): void {
    if (this.current === 'half_open' && this.probeInFlight > 0) {
      this.probeInFlight -= 1;
    }
  }

  recordStatus(statusCode: number): void {
    if (statusCode >= 500) {
      this.recordFailure();
    } else {
      this.recordSuccess();
    }
  }

  recordSuccess(): void {
    this.refresh();
    if (this.current === 'half_open') {
      this.releaseProbe();
      this.probeSuccesses += 1;
      if (this.probeSuccesses >= this.halfOpenProbes) {
        this.close();
      }
      return;
    }
    if (this.current === 'closed') {
      this.addToWindow(true);
    }
  }

  recordFailure(): void {
    this.refresh();
    if (this.current === 'half_open') {
      this.releaseProbe();
      this.trip();
      return;
    }
    if (this.current === 'closed') {
      this.addToWindow(false);
      this.evaluate();
    }
  }

  snapshot(): CircuitSnapshot {
    this.refresh();
    const { requests, failures } = this.windowTotals();
    return {
      state: this.current,
      requestsInWindow: requests,
      failuresInWindow: failures,
      openUntil: this.current === 'open' ? this.openUntil : null,
      tripCount: this.tripCount,
    };
  }

  private releaseProbe(): void {
    if (this.probeInFlight > 0) this.probeInFlight -= 1;
  }

  private refresh(): void {
    if (this.current === 'open' && this.clock() >= this.openUntil) {
      this.current = 'half_open';
      this.probeInFlight = 0;
      this.probeSuccesses = 0;
    }
  }

  private trip(): void {
    this.tripCount += 1;
    const exponent = Math.min(this.tripCount - 1, 5);
    const jitter = 0.8 + this.random() * 0.4;
    this.openUntil = this.clock() + Math.round(this.openForMs * 2 ** exponent * jitter);
    this.current = 'open';
    this.probeInFlight = 0;
    this.probeSuccesses = 0;
    this.clearWindow();
  }

  private close(): void {
    this.current = 'closed';
    this.probeInFlight = 0;
    this.probeSuccesses = 0;
    this.tripCount = 0;
    this.clearWindow();
  }

  private evaluate(): void {
    const { requests, failures } = this.windowTotals();
    if (requests < this.minRequests) return;
    if (failures / requests >= this.failureRate) {
      this.trip();
    }
  }

  private addToWindow(success: boolean): void {
    const now = this.clock();
    const index = Math.floor(now / this.bucketMs) % BUCKET_COUNT;
    const startMs = Math.floor(now / this.bucketMs) * this.bucketMs;
    const bucket = this.buckets[index]!;
    if (bucket.startMs !== startMs) {
      bucket.startMs = startMs;
      bucket.requests = 0;
      bucket.failures = 0;
    }
    bucket.requests += 1;
    if (!success) bucket.failures += 1;
  }

  private windowTotals(): { requests: number; failures: number } {
    const now = this.clock();
    const oldest = now - this.windowMs;
    let requests = 0;
    let failures = 0;
    for (const bucket of this.buckets) {
      if (bucket.startMs > oldest && bucket.startMs <= now) {
        requests += bucket.requests;
        failures += bucket.failures;
      }
    }
    return { requests, failures };
  }

  private clearWindow(): void {
    for (const bucket of this.buckets) {
      bucket.startMs = 0;
      bucket.requests = 0;
      bucket.failures = 0;
    }
  }
}
