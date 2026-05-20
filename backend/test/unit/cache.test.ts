import { describe, expect, it } from 'vitest';
import { buildCacheKey, hashPath, normalizeEncoding, varyHash } from '../../src/cache/key.js';
import {
  etagMatches,
  isRequestCacheable,
  isResponseCacheable,
  responseTtlMs,
} from '../../src/cache/cacheability.js';
import type { CacheConfig } from '../../src/config/types.js';

const cache: CacheConfig = {
  ttlMs: 30_000,
  staleIfErrorMs: 300_000,
  vary: ['user'],
  maxBodyBytes: 1024,
  invalidateOnWrite: true,
  cacheableStatuses: [200],
};

const input = {
  prefix: 'gw:',
  routeId: 'users',
  version: 0,
  method: 'GET',
  path: '/users/1',
  query: 'b=2&a=1',
  vary: ['user'],
  userId: 'u1',
  headers: { accept: 'application/json', 'accept-encoding': 'gzip, br' },
};

describe('cache keys', () => {
  it('is stable across query parameter ordering', () => {
    expect(hashPath('/users/1', 'a=1&b=2')).toBe(hashPath('/users/1', 'b=2&a=1'));
    expect(buildCacheKey(input)).toBe(buildCacheKey({ ...input, query: 'a=1&b=2' }));
  });

  it('changes with path, query, version and method', () => {
    const base = buildCacheKey(input);
    expect(buildCacheKey({ ...input, path: '/users/2' })).not.toBe(base);
    expect(buildCacheKey({ ...input, query: 'a=1' })).not.toBe(base);
    expect(buildCacheKey({ ...input, version: 1 })).not.toBe(base);
    expect(buildCacheKey({ ...input, method: 'HEAD' })).not.toBe(base);
  });

  it('separates users when varying on user', () => {
    expect(varyHash(input)).not.toBe(varyHash({ ...input, userId: 'u2' }));
    expect(buildCacheKey(input)).toBe(buildCacheKey({ ...input }));
  });

  it('shares a key when varying on none', () => {
    expect(varyHash({ ...input, vary: ['none'] })).toBe('shared');
    expect(varyHash({ ...input, vary: [] })).toBe('shared');
  });

  it('normalizes accept-encoding', () => {
    expect(normalizeEncoding('gzip, deflate, br')).toBe('br');
    expect(normalizeEncoding('gzip, deflate')).toBe('gzip');
    expect(normalizeEncoding(undefined)).toBe('identity');
    expect(normalizeEncoding('*')).toBe('identity');
  });

  it('varies on accept-encoding', () => {
    const gzip = buildCacheKey({ ...input, vary: ['accept-encoding'], headers: { 'accept-encoding': 'gzip' } });
    const br = buildCacheKey({ ...input, vary: ['accept-encoding'], headers: { 'accept-encoding': 'br' } });
    expect(gzip).not.toBe(br);
  });
});

describe('cacheability', () => {
  it('only caches GET and HEAD without Range', () => {
    expect(isRequestCacheable(cache, { method: 'GET', headers: {} })).toBe(true);
    expect(isRequestCacheable(cache, { method: 'HEAD', headers: {} })).toBe(true);
    expect(isRequestCacheable(cache, { method: 'POST', headers: {} })).toBe(false);
    expect(isRequestCacheable(cache, { method: 'GET', headers: { range: 'bytes=0-1' } })).toBe(false);
    expect(isRequestCacheable(null, { method: 'GET', headers: {} })).toBe(false);
  });

  it('honours response cache control, cookies, vary star and streaming types', () => {
    expect(isResponseCacheable(cache, 200, {})).toBe(true);
    expect(isResponseCacheable(cache, 500, {})).toBe(false);
    expect(isResponseCacheable(cache, 200, { 'set-cookie': 'a=b' })).toBe(false);
    expect(isResponseCacheable(cache, 200, { 'cache-control': 'no-store' })).toBe(false);
    expect(isResponseCacheable(cache, 200, { 'cache-control': 'private, max-age=60' })).toBe(false);
    expect(isResponseCacheable(cache, 200, { 'cache-control': 'no-cache' })).toBe(false);
    expect(isResponseCacheable(cache, 200, { vary: '*' })).toBe(false);
    expect(isResponseCacheable(cache, 200, { 'content-type': 'text/event-stream' })).toBe(false);
  });

  it('uses the smaller of the configured TTL and upstream max-age', () => {
    expect(responseTtlMs(cache, {})).toBe(30_000);
    expect(responseTtlMs(cache, { 'cache-control': 'max-age=5' })).toBe(5_000);
    expect(responseTtlMs(cache, { 'cache-control': 'max-age=600' })).toBe(30_000);
  });

  it('matches etags', () => {
    expect(etagMatches('"v1"', '"v1"')).toBe(true);
    expect(etagMatches('"v0", "v1"', '"v1"')).toBe(true);
    expect(etagMatches('*', '"v1"')).toBe(true);
    expect(etagMatches('"v2"', '"v1"')).toBe(false);
    expect(etagMatches(undefined, '"v1"')).toBe(false);
    expect(etagMatches('"v1"', null)).toBe(false);
  });
});
