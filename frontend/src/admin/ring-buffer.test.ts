import { describe, expect, it } from 'vitest';
import { RingBuffer } from './ring-buffer';

describe('RingBuffer', () => {
  it('keeps insertion order until full', () => {
    const buffer = new RingBuffer<number>(3);
    buffer.push(1);
    buffer.push(2);
    expect(buffer.toArray()).toEqual([1, 2]);
    expect(buffer.size).toBe(2);
  });

  it('drops the oldest item on overflow', () => {
    const buffer = new RingBuffer<number>(3);
    buffer.pushMany([1, 2, 3, 4, 5]);
    expect(buffer.toArray()).toEqual([3, 4, 5]);
    expect(buffer.newestFirst()).toEqual([5, 4, 3]);
    expect(buffer.size).toBe(3);
  });

  it('clears and rejects invalid capacity', () => {
    const buffer = new RingBuffer<string>(2);
    buffer.push('a');
    buffer.clear();
    expect(buffer.toArray()).toEqual([]);
    expect(() => new RingBuffer(0)).toThrow();
  });
});
