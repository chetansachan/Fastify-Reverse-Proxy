// [fastify-proxy]: draft implementation v1
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startAuthServer, type AuthServer } from '../helpers/auth-server.js';
import { startGateway, type TestGateway } from '../helpers/gateway.js';
import { startUpstream, type TestUpstream } from '../helpers/upstream.js';

const redisUrl = process.env.TEST_REDIS_URL ?? '';
const suite = redisUrl ? describe : describe.skip;

suite('rate limiting', () => {
  let upstream: TestUpstream;
  let auth: AuthServer;
  let gw: TestGateway;

  beforeAll(async () => {
    upstream = await startUpstream('users-1');
    auth = await startAuthServer();
    gw = await startGateway({
      redisUrl,
      auth: { issuer: auth.issuer, audience: auth.audience, jwksUrl: auth.jwksUrl },
      upstreams: { users: { instances: [upstream.url] } },
      routes: [
        {
          id: 'ip-limited',
          prefix: '/ip-limited',
          upstream: 'users',
          auth: 'none',
          stripPrefix: true,
          addPrefix: '/whoami',
          rateLimit: { max: 2, window: '1m', key: 'ip' },
        },
        {
          id: 'user-limited',
          prefix: '/user-limited',
          upstream: 'users',
          stripPrefix: true,
          addPrefix: '/whoami',
          rateLimit: { max: 2, window: '1m', key: 'user' },
        },
      ],
    });
  });

  afterAll(async () => {
    await gw?.close();
    await upstream?.close();
    await auth?.close();
  });

  it('limits per IP and exposes standard headers', async () => {
    const first = await gw.app.inject({ method: 'GET', url: '/ip-limited' });
    expect(first.statusCode).toBe(200);
    expect(first.headers['x-ratelimit-limit']).toBe('2');
    expect(first.headers['x-ratelimit-remaining']).toBe('1');

    const second = await gw.app.inject({ method: 'GET', url: '/ip-limited' });
    expect(second.statusCode).toBe(200);
    expect(second.headers['x-ratelimit-remaining']).toBe('0');

    const third = await gw.app.inject({ method: 'GET', url: '/ip-limited' });
    expect(third.statusCode).toBe(429);
    expect(third.headers['retry-after']).toBeDefined();
    expect(third.json()).toMatchObject({ statusCode: 429, code: 'RATE_LIMITED' });
  });

  it('keeps per-user counters independent', async () => {
    const userA = auth.mint({ sub: 'user-a' });
    const userB = auth.mint({ sub: 'user-b' });

    expect((await gw.app.inject({ url: '/user-limited', headers: { authorization: `Bearer ${userA}` } })).statusCode).toBe(200);
    expect((await gw.app.inject({ url: '/user-limited', headers: { authorization: `Bearer ${userA}` } })).statusCode).toBe(200);
    expect((await gw.app.inject({ url: '/user-limited', headers: { authorization: `Bearer ${userA}` } })).statusCode).toBe(429);

    const other = await gw.app.inject({ url: '/user-limited', headers: { authorization: `Bearer ${userB}` } });
    expect(other.statusCode).toBe(200);
  });

  it('runs the route limiter after authentication', async () => {
    const anonymous = await gw.app.inject({ url: '/user-limited' });
    expect(anonymous.statusCode).toBe(401);
    const anonymousAgain = await gw.app.inject({ url: '/user-limited' });
    expect(anonymousAgain.statusCode).toBe(401);

    const userC = auth.mint({ sub: 'user-c' });
    const allowed = await gw.app.inject({ url: '/user-limited', headers: { authorization: `Bearer ${userC}` } });
    expect(allowed.statusCode).toBe(200);
  });

  it('runs the IP limiter before authentication', async () => {
    const ordering = await startGateway({
      redisUrl,
      auth: { issuer: auth.issuer, audience: auth.audience, jwksUrl: auth.jwksUrl },
      server: { globalRateLimit: { max: 2, window: '1m' } },
      upstreams: { users: { instances: [upstream.url] } },
      routes: [{ id: 'users', prefix: '/users', upstream: 'users' }],
    });

    try {
      const responses = [];
      for (let i = 0; i < 3; i += 1) {
        responses.push(await ordering.app.inject({ method: 'GET', url: '/users/1' }));
      }
      expect(responses[0]?.statusCode).toBe(401);
      expect(responses[1]?.statusCode).toBe(401);
      expect(responses[2]?.statusCode).toBe(429);
    } finally {
      await ordering.close();
    }
  });

  it('shares counters across gateway replicas through Redis', async () => {
    const prefix = `gwtest:shared:${Date.now()}:`;
    const options = {
      redisUrl,
      prefix,
      auth: { issuer: auth.issuer, audience: auth.audience, jwksUrl: auth.jwksUrl },
      upstreams: { users: { instances: [upstream.url] } },
      routes: [
        {
          id: 'shared',
          prefix: '/shared',
          upstream: 'users',
          auth: 'none' as const,
          stripPrefix: true,
          addPrefix: '/whoami',
          rateLimit: { max: 3, window: '1m' as const, key: 'ip' as const },
        },
      ],
    };

    const replicaA = await startGateway(options);
    const replicaB = await startGateway(options);
    try {
      const responses = [
        await replicaA.app.inject({ url: '/shared' }),
        await replicaA.app.inject({ url: '/shared' }),
        await replicaB.app.inject({ url: '/shared' }),
        await replicaB.app.inject({ url: '/shared' }),
      ];
      expect(responses.map((response) => response.statusCode)).toEqual([200, 200, 200, 429]);

      const headers = responses[3]?.headers;
      expect(headers?.['retry-after']).toBeDefined();
    } finally {
      await replicaA.close();
      await replicaB.close();
    }
  });

  it('keys IP limits by the forwarded client when trustProxy is configured', async () => {
    const trusted = await startGateway({
      redisUrl,
      auth: { issuer: auth.issuer, audience: auth.audience, jwksUrl: auth.jwksUrl },
      server: { trustProxy: '127.0.0.1' },
      upstreams: { users: { instances: [upstream.url] } },
      routes: [
        {
          id: 'per-ip',
          prefix: '/per-ip',
          upstream: 'users',
          auth: 'none',
          stripPrefix: true,
          addPrefix: '/whoami',
          rateLimit: { max: 1, window: '1m', key: 'ip' },
        },
      ],
    });

    try {
      const first = await trusted.app.inject({ url: '/per-ip', headers: { 'x-forwarded-for': '198.51.100.10' } });
      const second = await trusted.app.inject({ url: '/per-ip', headers: { 'x-forwarded-for': '198.51.100.10' } });
      const otherClient = await trusted.app.inject({ url: '/per-ip', headers: { 'x-forwarded-for': '198.51.100.11' } });

      expect(first.statusCode).toBe(200);
      expect(second.statusCode).toBe(429);
      expect(otherClient.statusCode).toBe(200);
    } finally {
      await trusted.close();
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
          rateLimit: { max: 1, window: '1m', key: 'ip' },
          cache: { ttl: '1m', vary: ['none'] },
        },
      ],
    });

    try {
      const started = Date.now();
      const responses = await Promise.all([
        degraded.app.inject({ url: '/degraded' }),
        degraded.app.inject({ url: '/degraded' }),
      ]);
      expect(Date.now() - started).toBeLessThan(2_000);
      for (const response of responses) {
        expect(response.statusCode).toBe(200);
      }
    } finally {
      await degraded.close();
    }
  });
});
