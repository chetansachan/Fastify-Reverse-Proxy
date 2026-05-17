// [fastify-proxy]: draft implementation v1
import { systemClock, type Clock } from '../shared/clock.js';

export interface RetryBudgetOptions {
  ratio?: number;
  minRetries?: number;
  windowMs?: number;
  clock?: Clock;
}

export class RetryBudget {
  private readonly ratio: number;
  private readonly minRetries: number;
  private readonly windowMs: number;
  private readonly clock: Clock;

  private requests = 0;
  private retries = 0;
  private windowStart: number;

  constructor(options: RetryBudgetOptions = {}) {
    this.ratio = options.ratio ?? 0.1;
    this.minRetries = options.minRetries ?? 10;
    this.windowMs = options.windowMs ?? 10_000;
    this.clock = options.clock ?? systemClock;
    this.windowStart = this.clock();
  }

  recordRequest(): void {
    this.roll();
    this.requests += 1;
  }

  tryRetry(): boolean {
    this.roll();
    const allowance = Math.floor(this.requests * this.ratio) + this.minRetries;
    if (this.retries >= allowance) return false;
    this.retries += 1;
    return true;
  }

  snapshot(): { requests: number; retries: number } {
    this.roll();
    return { requests: this.requests, retries: this.retries };
  }

  private roll(): void {
    const now = this.clock();
    if (now - this.windowStart >= this.windowMs) {
      this.windowStart = now;
      this.requests = 0;
      this.retries = 0;
    }
  }
}
