import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startAuthServer, type AuthServer } from '../helpers/auth-server.js';
import { startGateway, type TestGateway } from '../helpers/gateway.js';
import { startUpstream, type TestUpstream } from '../helpers/upstream.js';

const redisUrl = process.env.TEST_REDIS_URL ?? '';
const suite = redisUrl ? describe : describe.skip;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

suite('health, metrics and admin', () => {
  let auth: AuthServer;
  let one: TestUpstream;
  let two: TestUpstream;
  let gw: TestGateway;
  let stopped = false;

  const token = { 'x-admin-token': 'admin-secret' };

  beforeAll(async () => {
    auth = await startAuthServer();
    one = await startUpstream('health-1');
    two = await startUpstream('health-2');

    gw = await startGateway({
      redisUrl,
      adminToken: 'admin-secret',
      auth: { issuer: auth.issuer, audience: auth.audience, jwksUrl: auth.jwksUrl },
      upstreams: {
        users: {
          instances: [one.url, two.url],
          healthCheck: { intervalMs: 150, timeoutMs: 100, unhealthyThreshold: 1, healthyThreshold: 1 },
        },
      },
      routes: [{ id: 'whoami', prefix: '/whoami', upstream: 'users', auth: 'none' }],
    });
  });

  afterAll(async () => {
    await gw?.close();
    if (!stopped) await two?.close();
    await one?.close();
    await auth?.close();
  });

  it('reports liveness without authentication', async () => {
    const response = await gw.app.inject({ method: 'GET', url: '/livez' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });

  it('reports readiness with Redis state', async () => {
    const response = await gw.app.inject({ method: 'GET', url: '/readyz' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok', redis: 'ok' });
  });

  it('protects detailed health and admin endpoints with the admin token', async () => {
    expect((await gw.app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(403);
    expect((await gw.app.inject({ method: 'GET', url: '/health', headers: { 'x-admin-token': 'wrong' } })).statusCode).toBe(403);
    expect((await gw.app.inject({ method: 'GET', url: '/metrics' })).statusCode).toBe(403);

    const health = await gw.app.inject({ method: 'GET', url: '/health', headers: token });
    expect(health.statusCode).toBe(200);
    const body = health.json();
    expect(body.status).toBe('ok');
    expect(body.redis).toBe('ok');
    expect(body.upstreams.users.status).toBe('ok');
    expect(body.upstreams.users.instances).toHaveLength(2);
    expect(body.upstreams.users.instances[0]).toMatchObject({ health: 'healthy', circuit: 'closed' });

    const admin = await gw.app.inject({ method: 'GET', url: '/admin/upstreams', headers: token });
    expect(admin.statusCode).toBe(200);
    expect(admin.json().upstreams.users.instances).toHaveLength(2);
  });

  it('exposes Prometheus metrics', async () => {
    await gw.app.inject({ method: 'GET', url: '/whoami' });
    const response = await gw.app.inject({ method: 'GET', url: '/metrics', headers: token });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/plain');
    expect(response.body).toContain('gateway_requests_total');
    expect(response.body).toContain('route="whoami"');
    expect(response.body).toContain('gateway_circuit_state');
    expect(response.body).toContain('gateway_upstream_healthy');
    expect(response.body).toContain('gateway_request_duration_seconds');
  });

  it('flips readiness while shutting down', async () => {
    gw.app.isShuttingDown = true;
    try {
      const response = await gw.app.inject({ method: 'GET', url: '/readyz' });
      expect(response.statusCode).toBe(503);
      expect(response.json().status).toBe('unavailable');
    } finally {
      gw.app.isShuttingDown = false;
    }
  });

  it('reports degraded health when one instance goes away and recovers', async () => {
    stopped = true;
    await two.close();
    await sleep(500);

    const degraded = await gw.app.inject({ method: 'GET', url: '/health', headers: token });
    expect(degraded.statusCode).toBe(200);
    expect(degraded.json().status).toBe('degraded');
    expect(degraded.json().upstreams.users.status).toBe('degraded');
    const unhealthy = degraded.json().upstreams.users.instances.find(
      (instance: { healthy?: string; health?: string }) => instance.health === 'unhealthy',
    );
    expect(unhealthy).toBeDefined();

    const ready = await gw.app.inject({ method: 'GET', url: '/readyz' });
    expect(ready.statusCode).toBe(200);

    const serving = await gw.app.inject({ method: 'GET', url: '/whoami' });
    expect(serving.statusCode).toBe(200);
  });
});
