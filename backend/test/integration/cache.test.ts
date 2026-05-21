// [fastify-proxy]: draft implementation v1
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startAuthServer, type AuthServer } from '../helpers/auth-server.js';
import { startGateway, type TestGateway } from '../helpers/gateway.js';
import { startUpstream, type TestUpstream } from '../helpers/upstream.js';

const redisUrl = process.env.TEST_REDIS_URL ?? '';
const suite = redisUrl ? describe : describe.skip;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

suite('response caching', () => {
  let upstream: TestUpstream;
  let auth: AuthServer;
  let gw: TestGateway;
  let userA: string;
  let userB: string;

  beforeAll(async () => {
    upstream = await startUpstream('cache-upstream');
    auth = await startAuthServer();
    userA = auth.mint({ sub: 'user-a' });
    userB = auth.mint({ sub: 'user-b' });

    gw = await startGateway({
      redisUrl,
      auth: { issuer: auth.issuer, audience: auth.audience, jwksUrl: auth.jwksUrl },
      upstreams: { users: { instances: [upstream.url] } },
      routes: [
        {
          id: 'cacheable',
          prefix: '/cacheable',
          upstream: 'users',
          cache: { ttl: '10s', staleIfError: '5s', vary: ['user'] },
        },
        {
          id: 'short',
          prefix: '/short',
          upstream: 'users',
          stripPrefix: true,
          addPrefix: '/etag',
          cache: { ttl: '300ms', vary: ['user'] },
        },
        {
          id: 'etag',
          prefix: '/etag',
          upstream: 'users',
          auth: 'none',
          cache: { ttl: '10s', vary: ['none'] },
        },
        {
          id: 'shared',
          prefix: '/shared',
          upstream: 'users',
          stripPrefix: true,
          addPrefix: '/cacheable',
          cache: { ttl: '10s', vary: ['none'] },
        },
        {
          id: 'no-store',
          prefix: '/no-store',
          upstream: 'users',
          auth: 'none',
          cache: { ttl: '10s', vary: ['none'] },
        },
        {
          id: 'set-cookie',
          prefix: '/set-cookie',
          upstream: 'users',
          auth: 'none',
          cache: { ttl: '10s', vary: ['none'] },
        },
        {
          id: 'users',
          prefix: '/users',
          methods: ['GET', 'HEAD', 'POST'],
          upstream: 'users',
          cache: { ttl: '10s', staleIfError: '5s', vary: ['user'], invalidateOnWrite: true },
        },
        {
          id: 'stale',
          prefix: '/stale',
          upstream: 'users',
          stripPrefix: true,
          addPrefix: '/users/9',
          cache: { ttl: '200ms', staleIfError: '5s', vary: ['user'] },
        },
      ],
    });
  });

  afterAll(async () => {
    upstream?.setChaos({ failRate: 0, delayMs: 0 });
    await gw?.close();
    await upstream?.close();
    await auth?.close();
  });

  const get = (url: string, token: string) =>
    gw.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });

  it('serves the second request from cache with age and matching body', async () => {
    const before = upstream.callCount('/users/1');
    const first = await get('/users/1', userA);
    expect(first.statusCode).toBe(200);
    expect(first.headers['x-cache']).toBe('MISS');

    const second = await get('/users/1', userA);
    expect(second.statusCode).toBe(200);
    expect(second.headers['x-cache']).toBe('HIT');
    expect(Number(second.headers.age)).toBeGreaterThanOrEqual(0);
    expect(second.json()).toEqual(first.json());
    expect(upstream.callCount('/users/1') - before).toBe(1);
  });

  it('never serves one user\'s cached response to another user', async () => {
    const first = await get('/cacheable', userA);
    expect(first.statusCode).toBe(200);
    expect(first.headers['x-cache']).toBe('MISS');
    expect(first.json().userId).toBe('user-a');

    const second = await get('/cacheable', userB);
    expect(second.statusCode).toBe(200);
    expect(second.headers['x-cache']).toBe('MISS');
    expect(second.json().userId).toBe('user-b');

    const again = await get('/cacheable', userA);
    expect(again.headers['x-cache']).toBe('HIT');
    expect(again.json().userId).toBe('user-a');
  });

  it('shares the cache only when vary: [none] is explicit', async () => {
    const first = await get('/shared', userA);
    expect(first.statusCode).toBe(200);
    expect(first.headers['x-cache']).toBe('MISS');

    const second = await get('/shared', userB);
    expect(second.statusCode).toBe(200);
    expect(second.headers['x-cache']).toBe('HIT');
    expect(second.json().userId).toBe('user-a');
  });

  it('expires entries after the TTL', async () => {
    const first = await get('/short', userA);
    expect(first.headers['x-cache']).toBe('MISS');
    const second = await get('/short', userA);
    expect(second.headers['x-cache']).toBe('HIT');

    await sleep(400);

    const third = await get('/short', userA);
    expect(third.headers['x-cache']).toBe('MISS');
  });

  it('does not cache Cache-Control: no-store responses', async () => {
    const before = upstream.callCount('/no-store');
    const first = await get('/no-store', userA);
    expect(first.headers['x-cache']).toBe('MISS');
    const second = await get('/no-store', userA);
    expect(second.headers['x-cache']).toBe('MISS');
    expect(upstream.callCount('/no-store') - before).toBe(2);
    expect(second.body).not.toBe(first.body);
  });

  it('does not cache responses that set cookies', async () => {
    const before = upstream.callCount('/set-cookie');
    const first = await get('/set-cookie', userA);
    expect(first.headers['x-cache']).toBe('MISS');
    const second = await get('/set-cookie', userA);
    expect(second.headers['x-cache']).toBe('MISS');
    expect(upstream.callCount('/set-cookie') - before).toBe(2);
  });

  it('answers conditional requests from the cache with 304', async () => {
    const first = await get('/etag', userA);
    expect(first.statusCode).toBe(200);
    expect(first.headers.etag).toBe('"v1"');

    const second = await gw.app.inject({
      method: 'GET',
      url: '/etag',
      headers: { 'if-none-match': '"v1"' },
    });
    expect(second.statusCode).toBe(304);
    expect(second.headers['x-cache']).toBe('HIT');
    expect(second.body).toBe('');
  });

  it('invalidates the route cache on writes', async () => {
    const before = upstream.callCount('/users/7');
    const first = await get('/users/7', userA);
    expect(first.headers['x-cache']).toBe('MISS');
    const cached = await get('/users/7', userA);
    expect(cached.headers['x-cache']).toBe('HIT');

    const write = await gw.app.inject({
      method: 'POST',
      url: '/users',
      headers: { authorization: `Bearer ${userA}`, 'content-type': 'application/json' },
      payload: JSON.stringify({ name: 'New' }),
    });
    expect(write.statusCode).toBe(201);

    const after = await get('/users/7', userA);
    expect(after.headers['x-cache']).toBe('MISS');
    expect(upstream.callCount('/users/7') - before).toBe(2);
  });

  it('serves a stale entry when the upstream fails', async () => {
    const first = await get('/stale', userA);
    expect(first.statusCode).toBe(200);
    expect(first.headers['x-cache']).toBe('MISS');

    await sleep(250);
    try {
      upstream.setChaos({ failRate: 1 });
      const stale = await get('/stale', userA);
      expect(stale.statusCode).toBe(200);
      expect(stale.headers['x-cache']).toBe('STALE');
      expect(stale.json()).toEqual(first.json());
    } finally {
      upstream.setChaos({ failRate: 0 });
    }
  });

  it('coalesces concurrent misses into one upstream call', async () => {
    const isolatedUpstream = await startUpstream('single-flight-upstream');
    const isolatedGateway = await startGateway({
      redisUrl,
      auth: { issuer: auth.issuer, audience: auth.audience, jwksUrl: auth.jwksUrl },
      upstreams: { users: { instances: [isolatedUpstream.url] } },
      routes: [
        {
          id: 'single',
          prefix: '/single',
          upstream: 'users',
          auth: 'none',
          stripPrefix: true,
          addPrefix: '/cacheable',
          cache: { ttl: '10s', vary: ['none'] },
        },
      ],
    });

    try {
      isolatedUpstream.setChaos({ delayMs: 150 });
      const before = isolatedUpstream.callCount('/cacheable');
      const responses = await Promise.all(
        Array.from({ length: 20 }, () => isolatedGateway.app.inject({ method: 'GET', url: '/single' })),
      );

      for (const response of responses) {
        expect(response.statusCode).toBe(200);
      }
      expect(isolatedUpstream.callCount('/cacheable') - before).toBe(1);

      const hits = responses.filter((response) => response.headers['x-cache'] === 'HIT');
      expect(hits.length).toBeGreaterThanOrEqual(1);
    } finally {
      isolatedUpstream.setChaos({ delayMs: 0 });
      await isolatedGateway.close();
      await isolatedUpstream.close();
    }
  });

  it('fails open when Redis is unavailable', async () => {
    const degraded = await startGateway({
      redisUrl: 'redis://127.0.0.1:1',
      waitForRedis: false,
      auth: { issuer: auth.issuer, audience: auth.audience, jwksUrl: auth.jwksUrl },
      upstreams: { users: { instances: [upstream.url] } },
      routes: [
        {
          id: 'degraded',
          prefix: '/degraded',
          upstream: 'users',
          auth: 'none',
          stripPrefix: true,
          addPrefix: '/whoami',
          cache: { ttl: '1m', vary: ['none'] },
        },
      ],
    });

    try {
      const response = await degraded.app.inject({ method: 'GET', url: '/degraded' });
      expect(response.statusCode).toBe(200);
      expect(response.headers['x-cache']).toBe('BYPASS');
    } finally {
      await degraded.close();
    }
  });
});
