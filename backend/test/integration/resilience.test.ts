// [fastify-proxy]: draft implementation v1
import { afterEach, describe, expect, it } from 'vitest';
import { startAuthServer, type AuthServer } from '../helpers/auth-server.js';
import { startGateway } from '../helpers/gateway.js';
import { startUpstream } from '../helpers/upstream.js';

const redisUrl = process.env.TEST_REDIS_URL ?? '';
const suite = redisUrl ? describe : describe.skip;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

suite('load balancing and failure handling', () => {
  const cleanups: (() => Promise<void>)[] = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const cleanup = cleanups.pop();
      await cleanup?.();
    }
  });

  const track = <T extends { close(): Promise<void> }>(resource: T): T => {
    cleanups.push(() => resource.close());
    return resource;
  };

  async function authServer(): Promise<AuthServer> {
    return track(await startAuthServer());
  }

  function config(auth: AuthServer) {
    return { issuer: auth.issuer, audience: auth.audience, jwksUrl: auth.jwksUrl };
  }

  it('round-robins across healthy instances', async () => {
    const auth = await authServer();
    const a = track(await startUpstream('rr-a'));
    const b = track(await startUpstream('rr-b'));

    const gw = track(
      await startGateway({
        redisUrl,
        auth: config(auth),
        upstreams: { users: { instances: [a.url, b.url] } },
        routes: [{ id: 'whoami', prefix: '/whoami', upstream: 'users', auth: 'none' }],
      }),
    );

    const seen: string[] = [];
    for (let i = 0; i < 20; i += 1) {
      const response = await gw.app.inject({ method: 'GET', url: '/whoami' });
      expect(response.statusCode).toBe(200);
      seen.push(response.json().instance);
    }

    expect(seen.filter((name) => name === 'rr-a')).toHaveLength(10);
    expect(seen.filter((name) => name === 'rr-b')).toHaveLength(10);
  });

  it('fails over to a healthy instance when one is down, and records retries', async () => {
    const auth = await authServer();
    const alive = track(await startUpstream('failover-a'));
    const dead = await startUpstream('failover-b');

    const gw = track(
      await startGateway({
        redisUrl,
        auth: config(auth),
        upstreams: {
          users: {
            instances: [alive.url, dead.url],
            retries: { max: 1, methods: ['GET'] },
            circuitBreaker: { minRequests: 1_000 },
          },
        },
        routes: [{ id: 'whoami', prefix: '/whoami', upstream: 'users', auth: 'none' }],
      }),
    );

    await dead.close();

    const statuses: number[] = [];
    for (let i = 0; i < 10; i += 1) {
      const response = await gw.app.inject({ method: 'GET', url: '/whoami' });
      statuses.push(response.statusCode);
    }
    expect(statuses.every((status) => status === 200)).toBe(true);

    const metrics = await gw.app.inject({ method: 'GET', url: '/metrics' });
    expect(metrics.body).toMatch(/gateway_retries_total\{upstream="users"\} [1-9]/);
  });

  it('opens the breaker, fails fast, then recovers through a half-open probe', async () => {
    const auth = await authServer();
    const upstream = track(await startUpstream('breaker-up'));

    const gw = track(
      await startGateway({
        redisUrl,
        auth: config(auth),
        upstreams: {
          users: {
            instances: [upstream.url],
            circuitBreaker: { minRequests: 3, failureRate: 0.5, openFor: '200ms', halfOpenProbes: 1 },
          },
        },
        routes: [{ id: 'whoami', prefix: '/whoami', upstream: 'users', auth: 'none' }],
      }),
    );

    upstream.setChaos({ failRate: 1 });

    for (let i = 0; i < 3; i += 1) {
      const response = await gw.app.inject({ method: 'GET', url: '/whoami' });
      expect(response.statusCode).toBe(500);
      expect(response.headers['x-gateway-error']).toBeUndefined();
    }

    const callsBeforeOpen = upstream.callCount('/whoami');
    const fastFail = await gw.app.inject({ method: 'GET', url: '/whoami' });
    expect(fastFail.statusCode).toBe(503);
    expect(fastFail.json()).toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' });
    expect(fastFail.headers['retry-after']).toBeDefined();
    expect(fastFail.headers['x-gateway-error']).toBe('true');
    expect(upstream.callCount('/whoami')).toBe(callsBeforeOpen);

    const snapshot = await gw.app.inject({ method: 'GET', url: '/admin/upstreams' });
    expect(snapshot.json().upstreams.users.instances[0].circuit).toBe('open');

    upstream.setChaos({ failRate: 0 });
    await sleep(400);

    const recovered = await gw.app.inject({ method: 'GET', url: '/whoami' });
    expect(recovered.statusCode).toBe(200);
    expect(recovered.json().instance).toBe('breaker-up');

    const after = await gw.app.inject({ method: 'GET', url: '/admin/upstreams' });
    expect(after.json().upstreams.users.instances[0].circuit).toBe('closed');
  });

  it('maps a refused connection to 502 without leaking upstream details', async () => {
    const auth = await authServer();
    const gw = track(
      await startGateway({
        redisUrl,
        auth: config(auth),
        upstreams: {
          users: { instances: ['http://127.0.0.1:1'], circuitBreaker: { minRequests: 1_000 } },
        },
        routes: [{ id: 'whoami', prefix: '/whoami', upstream: 'users', auth: 'none' }],
      }),
    );

    const response = await gw.app.inject({ method: 'GET', url: '/whoami' });
    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({ code: 'UPSTREAM_ERROR', message: 'Upstream request failed' });
    expect(response.body).not.toContain('127.0.0.1');
  });

  it('does not retry non-idempotent requests', async () => {
    const auth = await authServer();
    const alive = track(await startUpstream('post-a'));
    const dead = await startUpstream('post-b');

    const gw = track(
      await startGateway({
        redisUrl,
        auth: config(auth),
        upstreams: {
          users: {
            instances: [dead.url, alive.url],
            retries: { max: 1, methods: ['GET'] },
            circuitBreaker: { minRequests: 1_000 },
          },
        },
        routes: [{ id: 'echo', prefix: '/echo', upstream: 'users', auth: 'none', methods: ['POST'] }],
      }),
    );
    await dead.close();

    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const response = await gw.app.inject({
        method: 'POST',
        url: '/echo',
        payload: 'hello',
        headers: { 'content-type': 'text/plain' },
      });
      statuses.push(response.statusCode);
    }

    expect(statuses).toContain(502);
    expect(statuses).toContain(200);
  });
});
