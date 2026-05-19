import type { CacheConfig } from '../config/types.js';

export interface RequestLike {
  method: string;
  headers: Record<string, string | string[] | undefined>;
}

export function isRequestCacheable(cache: CacheConfig | null, request: RequestLike): boolean {
  if (!cache) return false;
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return false;
  if (request.headers.range !== undefined) return false;
  return true;
}

export function isResponseCacheable(
  cache: CacheConfig,
  statusCode: number,
  headers: Record<string, string | string[] | undefined>,
): boolean {
  if (!cache.cacheableStatuses.includes(statusCode)) return false;
  if (headers['set-cookie'] !== undefined) return false;

  const cacheControl = headerString(headers['cache-control'])?.toLowerCase() ?? '';
  if (/(^|,)\s*(no-store|private|no-cache)\b/.test(cacheControl)) return false;

  const vary = headerString(headers.vary);
  if (vary?.trim() === '*') return false;

  const contentType = headerString(headers['content-type'])?.toLowerCase() ?? '';
  if (contentType.includes('text/event-stream')) return false;

  return true;
}

export function responseTtlMs(cache: CacheConfig, headers: Record<string, string | string[] | undefined>): number {
  const cacheControl = headerString(headers['cache-control'])?.toLowerCase() ?? '';
  const match = /(?:^|,)\s*max-age=(\d+)/.exec(cacheControl);
  if (!match) return cache.ttlMs;
  return Math.min(cache.ttlMs, Number(match[1]) * 1000);
}

export function etagMatches(ifNoneMatch: string | string[] | undefined, etag: string | null): boolean {
  if (!etag) return false;
  const header = Array.isArray(ifNoneMatch) ? ifNoneMatch.join(',') : ifNoneMatch;
  if (!header) return false;
  return header
    .split(',')
    .map((value) => value.trim())
    .some((value) => value === '*' || value === etag);
}

function headerString(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value.join(',') : value;
}
