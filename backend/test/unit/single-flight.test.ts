import { describe, expect, it } from 'vitest';
import { SingleFlight, waitWithTimeout } from '../../src/cache/single-flight.js';

describe('SingleFlight', () => {
  it('elects one leader and lets followers wait for it', async () => {
    const flight = new SingleFlight();
    const first = flight.begin('key');
    const second = flight.begin('key');
    expect(first.leader).toBe(true);
    expect(second.leader).toBe(false);
    expect(flight.inFlight).toBe(1);

    let settled = false;
    void second.wait.then(() => {
      settled = true;
    });

    flight.settle('key');
    await first.wait;
    await Promise.resolve();
    expect(settled).toBe(true);
    expect(flight.inFlight).toBe(0);

    const third = flight.begin('key');
    expect(third.leader).toBe(true);
    flight.settle('key');
  });

  it('reports a timeout without settling the flight', async () => {
    const flight = new SingleFlight();
    const ticket = flight.begin('key');
    expect(await waitWithTimeout(ticket.wait, 10)).toBe('timeout');
    flight.settle('key');
    expect(await waitWithTimeout(ticket.wait, 10)).toBe('settled');
  });

  it('treats settling an unknown key as a no-op', () => {
    const flight = new SingleFlight();
    expect(() => flight.settle('missing')).not.toThrow();
    expect(flight.inFlight).toBe(0);
  });
});
