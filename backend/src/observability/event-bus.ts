import { createHash } from 'node:crypto';
import type { CacheStatus } from '../gateway/context.js';

export interface RequestEvent {
  ts: number;
  reqId: string;
  method: string;
  route: string;
  path: string;
  status: number;
  durationMs: number;
  upstream: string | null;
  instance: string | null;
  cache: CacheStatus | null;
  userIdHash: string | null;
  retries: number;
  gatewayError: boolean;
}

export function hashUserId(userId: string | null): string | null {
  if (!userId) return null;
  return createHash('sha256').update(userId).digest('hex').slice(0, 12);
}

export class RequestEventBus {
  private readonly subscribers = new Set<(event: RequestEvent) => void>();

  publish(event: RequestEvent): void {
    for (const subscriber of this.subscribers) {
      try {
        subscriber(event);
      } catch {
        // A slow or closed subscriber must not affect request handling.
      }
    }
  }

  subscribe(subscriber: (event: RequestEvent) => void): () => void {
    this.subscribers.add(subscriber);
    return () => {
      this.subscribers.delete(subscriber);
    };
  }

  get size(): number {
    return this.subscribers.size;
  }
}
