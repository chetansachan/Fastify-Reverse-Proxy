// [fastify-proxy]: draft implementation v1
export class RingBuffer<T> {
  private readonly slots: (T | undefined)[];
  private start = 0;
  private length = 0;

  constructor(readonly capacity: number) {
    if (capacity <= 0) throw new Error('capacity must be greater than 0');
    this.slots = new Array<T | undefined>(capacity);
  }

  get size(): number {
    return this.length;
  }

  push(item: T): void {
    const index = (this.start + this.length) % this.capacity;
    this.slots[index] = item;
    if (this.length < this.capacity) {
      this.length += 1;
    } else {
      this.start = (this.start + 1) % this.capacity;
    }
  }

  pushMany(items: readonly T[]): void {
    for (const item of items) this.push(item);
  }

  toArray(): T[] {
    const output: T[] = [];
    for (let offset = 0; offset < this.length; offset += 1) {
      const item = this.slots[(this.start + offset) % this.capacity];
      if (item !== undefined) output.push(item);
    }
    return output;
  }

  newestFirst(): T[] {
    return this.toArray().reverse();
  }

  clear(): void {
    this.slots.fill(undefined);
    this.start = 0;
    this.length = 0;
  }
}
