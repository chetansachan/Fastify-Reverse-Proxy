import { describe, expect, it } from 'vitest';
import { createManualClock } from '../../src/shared/clock.js';
import { CircuitBreaker, type CircuitBreakerOptions } from '../../src/upstream/circuit-breaker.js';

function make(overrides: Partial<CircuitBreakerOptions> = {}) {
  const clock = createManualClock(1_000);
  const breaker = new CircuitBreaker({
    windowMs: 1_000,
    minRequests: 4,
    failureRate: 0.5,
    openForMs: 100,
    halfOpenProbes: 1,
    clock: clock.now,
    random: () => 0.5,
    ...overrides,
  });
  return { breaker, clock };
}

describe('CircuitBreaker', () => {
  it('starts closed and allows traffic', () => {
    const { breaker } = make();
    expect(breaker.state).toBe('closed');
    expect(breaker.allow()).toBe(true);
  });

  it('does not trip below minRequests', () => {
    const { breaker } = make();
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordFailure();
    expect(breaker.state).toBe('closed');
  });

  it('trips when the failure rate reaches the threshold', () => {
    const { breaker } = make({ minRequests: 4, failureRate: 0.5 });
    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordSuccess();
    breaker.recordSuccess();
    expect(breaker.state).toBe('closed');
    breaker.recordFailure();
    expect(breaker.state).toBe('open');
    expect(breaker.allow()).toBe(false);
  });

  it('never counts 4xx responses as failures', () => {
    const { breaker } = make({ minRequests: 4, failureRate: 0.5 });
    for (let i = 0; i < 20; i += 1) {
      breaker.recordStatus(404);
    }
    expect(breaker.state).toBe('closed');
  });

  it('moves to half open after the cool-down and closes on probe success', () => {
    const { breaker, clock } = make({ minRequests: 1, halfOpenProbes: 1 });
    breaker.recordFailure();
    expect(breaker.state).toBe('open');

    clock.advance(99);
    expect(breaker.state).toBe('open');

    clock.advance(1);
    expect(breaker.state).toBe('half_open');
    expect(breaker.allow()).toBe(true);

    breaker.acquire();
    expect(breaker.allow()).toBe(false);
    breaker.recordSuccess();
    expect(breaker.state).toBe('closed');
  });

  it('limits the number of concurrent half-open probes', () => {
    const { breaker, clock } = make({ minRequests: 1, halfOpenProbes: 2 });
    breaker.recordFailure();
    clock.advance(100);

    expect(breaker.allow()).toBe(true);
    breaker.acquire();
    expect(breaker.allow()).toBe(true);
    breaker.acquire();
    expect(breaker.allow()).toBe(false);

    breaker.recordSuccess();
    expect(breaker.state).toBe('half_open');
    breaker.recordSuccess();
    expect(breaker.state).toBe('closed');
  });

  it('reopens with exponential backoff and jitter when a probe fails', () => {
    const { breaker, clock } = make({ minRequests: 1, halfOpenProbes: 1, openForMs: 100 });

    breaker.recordFailure();
    clock.advance(100);
    expect(breaker.state).toBe('half_open');

    breaker.acquire();
    breaker.recordFailure();
    expect(breaker.state).toBe('open');

    clock.advance(199);
    expect(breaker.state).toBe('open');
    clock.advance(1);
    expect(breaker.state).toBe('half_open');
  });

  it('forgets failures outside the rolling window', () => {
    const { breaker, clock } = make({ minRequests: 2, failureRate: 1 });
    breaker.recordFailure();
    expect(breaker.state).toBe('closed');

    clock.advance(2_000);
    breaker.recordFailure();
    expect(breaker.state).toBe('closed');

    const snapshot = breaker.snapshot();
    expect(snapshot.requestsInWindow).toBe(1);
    expect(snapshot.failuresInWindow).toBe(1);
  });

  it('reports its window in the snapshot', () => {
    const { breaker } = make();
    breaker.recordSuccess();
    breaker.recordFailure();
    const snapshot = breaker.snapshot();
    expect(snapshot.requestsInWindow).toBe(2);
    expect(snapshot.failuresInWindow).toBe(1);
    expect(snapshot.state).toBe('closed');
  });
});
