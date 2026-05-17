import type { CacheEntry } from '../cache/types.js';

export type CacheStatus = 'HIT' | 'MISS' | 'BYPASS' | 'STALE';
export type RateLimitTier = 'ip' | 'route';

export interface RequestContext {
  routeId: string | null;
  upstream: string | null;
  instanceUrl: string | null;
  cacheStatus: CacheStatus | null;
  cacheKey: string | null;
  staleEntry: CacheEntry | null;
  cacheFillKey: string | null;
  startedAt: number;
  upstreamStartedAt: number | null;
  upstreamMs: number | null;
  userId: string | null;
  clientIp: string;
  forwardedFor: string;
  rateLimitTier: RateLimitTier | null;
  retries: number;
  gatewayError: boolean;
  lab: boolean;
  trace: string[];
}

export function createRequestContext(clientIp: string, forwardedFor: string): RequestContext {
  return {
    routeId: null,
    upstream: null,
    instanceUrl: null,
    cacheStatus: null,
    cacheKey: null,
    staleEntry: null,
    cacheFillKey: null,
    startedAt: Date.now(),
    upstreamStartedAt: null,
    upstreamMs: null,
    userId: null,
    clientIp,
    forwardedFor,
    rateLimitTier: null,
    retries: 0,
    gatewayError: false,
    lab: false,
    trace: [],
  };
}
