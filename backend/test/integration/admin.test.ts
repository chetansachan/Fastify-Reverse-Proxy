// [fastify-proxy]: draft implementation v1
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startAuthServer, type AuthServer } from '../helpers/auth-server.js';
import { startGateway, type TestGateway } from '../helpers/gateway.js';
import { startUpstream, type TestUpstream } from '../helpers/upstream.js';
import { RequestEventBus } from '../../src/observability/event-bus.js';

const redisUrl = process.env.TEST_REDIS_URL ?? '';
const suite = redisUrl ? describe : describe.skip;

const adminHeaders = { 'x-admin-token': 'admin-secret', 'content-type': 'application/json' };

suite('admin plane', () => {
  let upstream: TestUpstream;
  let auth: AuthServer;
  let gw: TestGateway;
  let token: string;

  beforeAll(async () => {
    upstream = await startUpstream('admin-upstream');
    auth = await startAuthServer();
    token = auth.mint({ sub: 'u_admin', roles: ['admin'] });

    gw = await startGateway({
      redisUrl,
      adminToken: 'admin-secret',
      demoMode: true,
      auth: { issuer: auth.issuer, audience: auth.audience, jwksUrl: auth.jwksUrl },
      upstreams: { users: { instances: [upstream.url] } },
      routes: [
        {
          id: 'whoami',
          prefix: '/whoami',
          upstream: 'users',
          rateLimit: { max: 100, window: '1m', key: 'user' },
        },
        {
          id: 'public',
          prefix: '/public',
          upstream: 'users',
          auth: 'none',
          stripPrefix: true,
          addPrefix: '/whoami',
        },
        {
          id: 'cached',
          prefix: '/cached',
          upstream: 'users',
          auth: 'none',
          stripPrefix: true,
          addPrefix: '/whoami',
          cache: { ttl: '1m', vary: ['none'] },
        },
      ],
    });
  });

  afterAll(async () => {
    await gw?.close();
    await upstream?.close();
    await auth?.close();
  });

  it('returns a secret-free parsed configuration', async () => {
    const response = await gw.app.inject({ method: 'GET', url: '/admin/config', headers: adminHeaders });
    expect(response.statusCode).toBe(200);

    const body = response.json();
    expect(body.routes.map((route: { id: string }) => route.id)).toEqual(['whoami', 'public', 'cached']);
    expect(body.upstreams.users.instances[0].url).toBe(upstream.url);
    expect(body.admin).toEqual({ demoMode: true, tokenRequired: true });
    expect(body.auth.jwksConfigured).toBe(true);
    expect(JSON.stringify(body)).not.toContain(auth.jwksUrl);
    expect(body.redis.url).not.toContain('password');
  });

  it('returns a valid round-trippable YAML rendering of the running config', async () => {
    const response = await gw.app.inject({ method: 'GET', url: '/admin/config/yaml', headers: adminHeaders });
    expect(response.statusCode).toBe(200);
    const yaml = response.json().yaml as string;
    expect(yaml).toContain('routes:');
    expect(yaml).toContain('staleIfError');
    expect(yaml).not.toContain('admin-secret');

    const validation = await gw.app.inject({
      method: 'POST',
      url: '/admin/config/validate',
      headers: adminHeaders,
      payload: JSON.stringify({ yaml }),
    });
    expect(validation.statusCode).toBe(200);
    expect(validation.json()).toEqual({ valid: true, errors: [] });
  });

  it('validates YAML with the gateway parser', async () => {
    const validYaml = JSON.stringify({
      server: {},
      auth: {
        issuer: 'https://auth.test.local',
        audience: 'gateway',
        jwks: 'http://127.0.0.1:9999/.well-known/jwks.json',
      },
      upstreams: { users: { instances: [{ url: 'http://127.0.0.1:9999' }] } },
      routes: [{ id: 'users', prefix: '/users', upstream: 'users' }],
    });

    const valid = await gw.app.inject({
      method: 'POST',
      url: '/admin/config/validate',
      headers: adminHeaders,
      payload: JSON.stringify({ yaml: validYaml }),
    });
    expect(valid.statusCode).toBe(200);
    expect(valid.json()).toEqual({ valid: true, errors: [] });

    const invalid = await gw.app.inject({
      method: 'POST',
      url: '/admin/config/validate',
      headers: adminHeaders,
      payload: JSON.stringify({
        yaml: JSON.stringify({
          server: {},
          auth: { issuer: 'https://auth.test.local', audience: 'gateway', jwks: 'http://127.0.0.1:9/jwks.json' },
          upstreams: { users: { instances: [{ url: 'http://127.0.0.1:9999' }] } },
          routes: [{ id: 'users', prefix: '/users', upstream: 'missing' }],
        }),
      }),
    });
    expect(invalid.statusCode).toBe(200);
    expect(invalid.json().valid).toBe(false);
    expect(invalid.json().errors.join(' ')).toMatch(/unknown upstream "missing"/);
  });

  it('invalidates a route cache version', async () => {
    const first = await gw.app.inject({
      method: 'POST',
      url: '/admin/cache/invalidate',
      headers: adminHeaders,
      payload: JSON.stringify({ routeId: 'cached' }),
    });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ routeId: 'cached', version: 1 });

    const second = await gw.app.inject({
      method: 'POST',
      url: '/admin/cache/invalidate',
      headers: adminHeaders,
      payload: JSON.stringify({ routeId: 'cached' }),
    });
    expect(second.json().version).toBe(2);

    const unknown = await gw.app.inject({
      method: 'POST',
      url: '/admin/cache/invalidate',
      headers: adminHeaders,
      payload: JSON.stringify({ routeId: 'missing' }),
    });
    expect(unknown.statusCode).toBe(400);
  });

  it('proxies chaos controls to demo instances and blocks unknown ones', async () => {
    const list = await gw.app.inject({ method: 'GET', url: '/admin/chaos', headers: adminHeaders });
    expect(list.statusCode).toBe(200);
    expect(list.json().enabled).toBe(true);
    expect(list.json().instances).toEqual([{ upstream: 'users', url: upstream.url, chaos: null }]);

    const enable = await gw.app.inject({
      method: 'POST',
      url: '/admin/chaos',
      headers: adminHeaders,
      payload: JSON.stringify({ instance: upstream.url, failRate: 1 }),
    });
    expect(enable.statusCode).toBe(200);
    expect(enable.json().chaos.failRate).toBe(1);

    const failed = await gw.app.inject({ method: 'GET', url: '/public' });
    expect(failed.statusCode).toBe(500);

    await gw.app.inject({
      method: 'POST',
      url: '/admin/chaos',
      headers: adminHeaders,
      payload: JSON.stringify({ instance: upstream.url, failRate: 0 }),
    });

    const restored = await gw.app.inject({ method: 'GET', url: '/public' });
    expect(restored.statusCode).toBe(200);

    const unknown = await gw.app.inject({
      method: 'POST',
      url: '/admin/chaos',
      headers: adminHeaders,
      payload: JSON.stringify({ instance: 'http://127.0.0.1:1', failRate: 1 }),
    });
    expect(unknown.statusCode).toBe(400);
  });

  it('emits a trace header only for lab requests', async () => {
    const traced = await gw.app.inject({
      method: 'GET',
      url: '/whoami',
      headers: { authorization: `Bearer ${token}`, 'x-gateway-lab': 'true' },
    });
    expect(traced.statusCode).toBe(200);
    const trace = traced.headers['x-gateway-trace'];
    expect(trace).toBeDefined();
    expect(trace).toContain('context=ok');
    expect(trace).toContain('route=whoami');
    expect(trace).toContain('auth=ok');
    expect(trace).toContain('rl=ok:');
    expect(trace).toContain(`instance=${upstream.url}`);
    expect(trace).toContain('upstream=200');
    expect(traced.headers['server-timing']).toContain('upstream;dur=');

    const plain = await gw.app.inject({
      method: 'GET',
      url: '/whoami',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(plain.headers['x-gateway-trace']).toBeUndefined();
  });

  it('publishes access events to subscribers and stops after unsubscribe', () => {
    const bus = new RequestEventBus();
    const received: string[] = [];
    const unsubscribe = bus.subscribe((event) => received.push(event.reqId));
    bus.publish({
      ts: Date.now(),
      reqId: 'req-1',
      method: 'GET',
      route: 'whoami',
      path: '/whoami',
      status: 200,
      durationMs: 1,
      upstream: 'users',
      instance: null,
      cache: null,
      userIdHash: null,
      retries: 0,
      gatewayError: false,
    });
    unsubscribe();
    bus.publish({
      ts: Date.now(),
      reqId: 'req-2',
      method: 'GET',
      route: 'whoami',
      path: '/whoami',
      status: 200,
      durationMs: 1,
      upstream: 'users',
      instance: null,
      cache: null,
      userIdHash: null,
      retries: 0,
      gatewayError: false,
    });
    expect(received).toEqual(['req-1']);
    expect(bus.size).toBe(0);
  });
});
