// [fastify-proxy]: draft implementation v1
export interface FlightTicket {
  leader: boolean;
  wait: Promise<void>;
}

interface Flight {
  promise: Promise<void>;
  resolve: () => void;
}

export class SingleFlight {
  private readonly flights = new Map<string, Flight>();

  begin(key: string): FlightTicket {
    const existing = this.flights.get(key);
    if (existing) {
      return { leader: false, wait: existing.promise };
    }
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    this.flights.set(key, { promise, resolve });
    return { leader: true, wait: promise };
  }

  settle(key: string): void {
    const flight = this.flights.get(key);
    if (!flight) return;
    this.flights.delete(key);
    flight.resolve();
  }

  get inFlight(): number {
    return this.flights.size;
  }
}

export async function waitWithTimeout(promise: Promise<void>, timeoutMs: number): Promise<'settled' | 'timeout'> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const outcome = await Promise.race([
      promise.then(() => 'settled' as const),
      new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), timeoutMs);
      }),
    ]);
    return outcome;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
