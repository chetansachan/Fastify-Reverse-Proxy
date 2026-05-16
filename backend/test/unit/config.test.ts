import { describe, expect, it } from 'vitest';
import { interpolateEnv, parseConfigSource } from '../../src/config/load.js';
import { asUpstreamName } from '../../src/shared/brand.js';

const users = asUpstreamName('users');

function base(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    server: {},
    auth: {
      issuer: 'https://auth.test.local',
      audience: 'gateway',
      jwks: 'http://127.0.0.1:9999/.well-known/jwks.json',
    },
    redis: { url: 'redis://127.0.0.1:6379', keyPrefix: 'test:' },
    upstreams: {
      users: { instances: [{ url: 'http://127.0.0.1:9000' }] },
    },
    routes: [{ id: 'users', prefix: '/users', upstream: 'users' }],
    ...overrides,
  });
}

const parse = (source: string, env: NodeJS.ProcessEnv = {}) => parseConfigSource(source, env, null);

describe('config loading', () => {
  it('applies defaults and parses durations and sizes', () => {
    const config = parse(base());
    expect(config.server.globalRateLimit).toEqual({ max: 1000, windowMs: 60_000 });
    expect(config.server.bodyLimitBytes).toBe(1024 * 1024);
    expect(config.upstreams.get(users)?.strategy).toBe('round_robin');
    expect(config.upstreams.get(users)?.timeouts).toEqual({ connectMs: 1000, headersMs: 3000, bodyMs: 10_000 });
    expect(config.upstreams.get(users)?.circuitBreaker.windowMs).toBe(30_000);
    expect(config.upstreams.get(users)?.circuitBreaker.openForMs).toBe(15_000);
    expect(config.routes[0]?.methods).toEqual(['GET', 'HEAD']);
    expect(config.routes[0]?.auth).toBe('required');
    expect(config.routes[0]?.cache).toBeNull();
  });

  it('parses route cache defaults per auth mode', () => {
    const config = parse(
      base({
        routes: [
          { id: 'users', prefix: '/users', upstream: 'users', cache: { ttl: '30s', staleIfError: '5m' } },
          { id: 'public', prefix: '/public', upstream: 'users', auth: 'none', cache: { ttl: '1m' } },
        ],
      }),
    );
    expect(config.routes[0]?.cache).toMatchObject({
      ttlMs: 30_000,
      staleIfErrorMs: 300_000,
      vary: ['user'],
      maxBodyBytes: 1024 * 1024,
      cacheableStatuses: [200],
    });
    expect(config.routes[1]?.cache?.vary).toEqual(['none']);
  });

  it('interpolates environment variables with defaults', () => {
    expect(interpolateEnv('url: ${REDIS_URL:-redis://localhost:6379}', {})).toBe('url: redis://localhost:6379');
    expect(interpolateEnv('url: ${REDIS_URL}', { REDIS_URL: 'redis://redis:6379' })).toBe('url: redis://redis:6379');
    expect(() => interpolateEnv('${MISSING}', {})).toThrow(/MISSING/);
  });

  it('rejects unknown upstreams', () => {
    expect(() =>
      parse(base({ routes: [{ id: 'ghost', prefix: '/ghost', upstream: 'nope' }] })),
    ).toThrow(/unknown upstream "nope"/);
  });

  it('rejects duplicate route ids and prefixes', () => {
    expect(() =>
      parse(
        base({
          routes: [
            { id: 'a', prefix: '/a', upstream: 'users' },
            { id: 'a', prefix: '/b', upstream: 'users' },
          ],
        }),
      ),
    ).toThrow(/duplicate route id/);

    expect(() =>
      parse(
        base({
          routes: [
            { id: 'a', prefix: '/a', upstream: 'users' },
            { id: 'b', prefix: '/a', upstream: 'users' },
          ],
        }),
      ),
    ).toThrow(/share the prefix/);
  });

  it('rejects overlapping prefixes and reserved admin paths', () => {
    expect(() =>
      parse(
        base({
          routes: [
            { id: 'a', prefix: '/a', upstream: 'users' },
            { id: 'b', prefix: '/a/b', upstream: 'users' },
          ],
        }),
      ),
    ).toThrow(/overlapping prefixes/);

    expect(() => parse(base({ routes: [{ id: 'h', prefix: '/health', upstream: 'users' }] }))).toThrow(
      /reserved admin path/,
    );
    expect(() => parse(base({ routes: [{ id: 'root', prefix: '/', upstream: 'users' }] }))).toThrow(/catch-all/);
  });

  it('rejects roles without required auth and user vary without auth', () => {
    expect(() =>
      parse(base({ routes: [{ id: 'a', prefix: '/a', upstream: 'users', roles: ['admin'] }] })),
    ).not.toThrow();

    expect(() =>
      parse(base({ routes: [{ id: 'a', prefix: '/a', upstream: 'users', auth: 'optional', roles: ['admin'] }] })),
    ).toThrow(/roles require auth: required/);

    expect(() =>
      parse(
        base({
          routes: [{ id: 'a', prefix: '/a', upstream: 'users', auth: 'none', cache: { ttl: '1m', vary: ['user'] } }],
        }),
      ),
    ).toThrow(/varies on "user"/);
  });

  it('rejects caching on non-idempotent-only routes', () => {
    expect(() =>
      parse(
        base({
          routes: [{ id: 'a', prefix: '/a', upstream: 'users', methods: ['POST'], cache: { ttl: '1m' } }],
        }),
      ),
    ).toThrow(/caching requires GET or HEAD/);
  });

  it('rejects numeric trustProxy hop counts', () => {
    expect(() => parse(base({ server: { trustProxy: 1 } }))).toThrow(/numeric hop counts are not supported/);
    expect(() => parse(base({ server: { trustProxy: '127.0.0.1' } }))).not.toThrow();
    expect(() => parse(base({ server: { trustProxy: true } }))).not.toThrow();
  });

  it('rejects unsafe JWT algorithms', () => {
    expect(() =>
      parse(
        base({
          auth: {
            issuer: 'https://auth.test.local',
            audience: 'gateway',
            jwks: 'http://127.0.0.1:9999/.well-known/jwks.json',
            algorithms: ['none'],
          },
        }),
      ),
    ).toThrow(/not an asymmetric algorithm/);
  });

  it('reports schema errors with their path', () => {
    expect(() =>
      parse(
        base({
          routes: [
            {
              id: 'a',
              prefix: '/a',
              upstream: 'users',
              rateLimit: { max: 0, window: '1m' },
            },
          ],
        }),
      ),
    ).toThrow(/routes\.0\.rateLimit\.max/);
  });

  it('rejects malformed durations and sizes', () => {
    expect(() =>
      parse(base({ routes: [{ id: 'a', prefix: '/a', upstream: 'users', timeoutMs: -1 }] })),
    ).toThrow(/routes\.0\.timeoutMs/);

    expect(() =>
      parse(
        base({
          server: { bodyLimit: '1 gigabyte' },
        }),
      ),
    ).toThrow(/server\.bodyLimit/);
  });

  it('rejects instances with paths or duplicate URLs', () => {
    expect(() =>
      parse(
        base({
          upstreams: { users: { instances: [{ url: 'http://127.0.0.1:9000/base' }] } },
        }),
      ),
    ).toThrow(/must not include a path/);

    expect(() =>
      parse(
        base({
          upstreams: {
            users: { instances: [{ url: 'http://127.0.0.1:9000' }, { url: 'http://127.0.0.1:9000' }] },
          },
        }),
      ),
    ).toThrow(/duplicate instance URL/);
  });
});
