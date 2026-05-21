// [fastify-proxy]: draft implementation v1
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateKeys, signToken } from '../helpers/jwt.js';
import { startAuthServer, type AuthServer } from '../helpers/auth-server.js';
import { startGateway, type TestGateway } from '../helpers/gateway.js';
import { startUpstream, type TestUpstream } from '../helpers/upstream.js';

const redisUrl = process.env.TEST_REDIS_URL ?? '';
const suite = redisUrl ? describe : describe.skip;

suite('authentication and authorization', () => {
  let upstream: TestUpstream;
  let auth: AuthServer;
  let gw: TestGateway;
  let strict: TestGateway;
  let rawRedisDown: TestGateway | null = null;

  const routes = [
    { id: 'users', prefix: '/users', upstream: 'users' },
    { id: 'whoami', prefix: '/whoami', upstream: 'users' },
    { id: 'login', prefix: '/login', upstream: 'users', auth: 'none' as const, stripPrefix: true, addPrefix: '/whoami' },
    {
      id: 'optional',
      prefix: '/optional',
      upstream: 'users',
      auth: 'optional' as const,
      stripPrefix: true,
      addPrefix: '/whoami',
    },
    {
      id: 'manage',
      prefix: '/manage',
      upstream: 'users',
      roles: ['admin'],
      stripPrefix: true,
      addPrefix: '/whoami',
    },
    {
      id: 'cached-admin',
      prefix: '/cached-admin',
      upstream: 'users',
      roles: ['admin'],
      stripPrefix: true,
      addPrefix: '/whoami',
      cache: { ttl: '1m', vary: ['none'] },
    },
  ];

  beforeAll(async () => {
    upstream = await startUpstream('users-1');
    auth = await startAuthServer();

    gw = await startGateway({
      redisUrl,
      auth: { issuer: auth.issuer, audience: auth.audience, jwksUrl: auth.jwksUrl },
      upstreams: { users: { instances: [upstream.url] } },
      routes,
    });

    strict = await startGateway({
      redisUrl,
      auth: {
        issuer: auth.issuer,
        audience: auth.audience,
        jwksUrl: auth.jwksUrl,
        denylist: { enabled: true, failClosed: true },
        forwardAuthorization: true,
      },
      upstreams: { users: { instances: [upstream.url] } },
      routes: [
        { id: 'whoami', prefix: '/whoami', upstream: 'users' },
        { id: 'users', prefix: '/users', upstream: 'users' },
      ],
    });
  });

  afterAll(async () => {
    await rawRedisDown?.close();
    await strict?.close();
    await gw?.close();
    await upstream?.close();
    await auth?.close();
  });

  const get = (app: TestGateway, url: string, headers: Record<string, string> = {}) =>
    app.app.inject({ method: 'GET', url, headers });

  it('rejects a missing token', async () => {
    const response = await get(gw, '/users/1');
    expect(response.statusCode).toBe(401);
    expect(response.json().code).toBe('INVALID_TOKEN');
    expect(response.headers['www-authenticate']).toContain('Bearer');
  });

  it('rejects expired tokens with TOKEN_EXPIRED', async () => {
    const token = auth.mint({ exp: Math.floor(Date.now() / 1000) - 30 });
    const response = await get(gw, '/users/1', { authorization: `Bearer ${token}` });
    expect(response.statusCode).toBe(401);
    expect(response.json().code).toBe('TOKEN_EXPIRED');
  });

  it('rejects the wrong audience and issuer', async () => {
    const wrongAudience = auth.mint({ aud: 'someone-else' });
    const audienceResponse = await get(gw, '/users/1', { authorization: `Bearer ${wrongAudience}` });
    expect(audienceResponse.statusCode).toBe(401);

    const wrongIssuer = auth.mint({ iss: 'https://evil.example' });
    const issuerResponse = await get(gw, '/users/1', { authorization: `Bearer ${wrongIssuer}` });
    expect(issuerResponse.statusCode).toBe(401);
  });

  it('rejects tokens signed by the wrong key', async () => {
    const rogue = generateKeys('test-auth-key');
    const token = signToken(
      {
        iss: auth.issuer,
        aud: auth.audience,
        sub: 'u_rogue',
        exp: Math.floor(Date.now() / 1000) + 300,
      },
      { keys: rogue },
    );
    const response = await get(gw, '/users/1', { authorization: `Bearer ${token}` });
    expect(response.statusCode).toBe(401);
  });

  it('rejects unsigned and algorithm-confusion tokens', async () => {
    const claims = {
      iss: auth.issuer,
      aud: auth.audience,
      sub: 'u_evil',
      exp: Math.floor(Date.now() / 1000) + 300,
    };
    const unsigned = signToken(claims, { keys: auth.keys, algorithm: 'none' });
    const noneResponse = await get(gw, '/users/1', { authorization: `Bearer ${unsigned}` });
    expect(noneResponse.statusCode).toBe(401);

    const hs256 = signToken(claims, { keys: auth.keys, algorithm: 'HS256' });
    const hsResponse = await get(gw, '/users/1', { authorization: `Bearer ${hs256}` });
    expect(hsResponse.statusCode).toBe(401);
  });

  it('rejects malformed authorization headers', async () => {
    const malformed = await get(gw, '/users/1', { authorization: 'Bearer not-a-jwt' });
    expect(malformed.statusCode).toBe(401);

    const basic = await get(gw, '/users/1', { authorization: 'Basic abc' });
    expect(basic.statusCode).toBe(401);
  });

  it('allows anonymous access on optional routes', async () => {
    const anonymous = await get(gw, '/optional');
    expect(anonymous.statusCode).toBe(200);
    expect(anonymous.json().userId).toBeNull();

    const identified = await get(gw, '/optional', { authorization: `Bearer ${auth.mint({ sub: 'u_opt' })}` });
    expect(identified.statusCode).toBe(200);
    expect(identified.json().userId).toBe('u_opt');
  });

  it('allows anonymous access on none routes', async () => {
    const response = await get(gw, '/login');
    expect(response.statusCode).toBe(200);
    expect(response.json().userId).toBeNull();
  });

  it('enforces route roles', async () => {
    const customer = auth.mint({ roles: ['customer'] });
    const denied = await get(gw, '/manage', { authorization: `Bearer ${customer}` });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().code).toBe('FORBIDDEN');

    const admin = auth.mint({ roles: ['customer', 'admin'] });
    const allowed = await get(gw, '/manage', { authorization: `Bearer ${admin}` });
    expect(allowed.statusCode).toBe(200);
  });

  it('strips forged identity headers and forwards trusted ones', async () => {
    const token = auth.mint({ sub: 'u_real', roles: ['customer'] });
    const response = await get(gw, '/whoami', {
      authorization: `Bearer ${token}`,
      'x-user-id': 'forged-admin',
      'x-user-roles': 'superuser',
      'x-internal-role': 'root',
      'x-gateway-route': 'fake',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      userId: 'u_real',
      roles: 'customer',
      gatewayRoute: 'whoami',
      authorization: null,
    });
  });

  it('does not forward authorization by default, but can be configured to', async () => {
    const token = auth.mint({ sub: 'u_fwd' });
    const normal = await get(gw, '/whoami', { authorization: `Bearer ${token}` });
    expect(normal.json().authorization).toBeNull();

    const forwarded = await get(strict, '/whoami', { authorization: `Bearer ${token}` });
    expect(forwarded.statusCode).toBe(200);
    expect(forwarded.json().authorization).toBe(`Bearer ${token}`);
  });

  it('checks authorization before the cache', async () => {
    const admin = auth.mint({ sub: 'u_admin', roles: ['admin'] });
    const customer = auth.mint({ sub: 'u_customer', roles: ['customer'] });

    const first = await get(gw, '/cached-admin', { authorization: `Bearer ${admin}` });
    expect(first.statusCode).toBe(200);
    expect(first.headers['x-cache']).toBe('MISS');

    const cached = await get(gw, '/cached-admin', { authorization: `Bearer ${admin}` });
    expect(cached.statusCode).toBe(200);
    expect(cached.headers['x-cache']).toBe('HIT');

    const unauthorized = await get(gw, '/cached-admin', { authorization: `Bearer ${customer}` });
    expect(unauthorized.statusCode).toBe(403);
    expect(unauthorized.json().code).toBe('FORBIDDEN');
    expect(unauthorized.body).not.toContain('u_admin');

    const anonymous = await get(gw, '/cached-admin');
    expect(anonymous.statusCode).toBe(401);
  });

  it('rejects revoked tokens when the denylist is enabled', async () => {
    const token = auth.mint({ sub: 'u_revoked', jti: 'revoked-1' });
    await strict.redis.set(`${strict.config.redis.keyPrefix}denylist:revoked-1`, '1');

    const response = await get(strict, '/users/1', { authorization: `Bearer ${token}` });
    expect(response.statusCode).toBe(401);
    expect(response.json().code).toBe('INVALID_TOKEN');
  });

  it('fails closed when the denylist store is unavailable', async () => {
    rawRedisDown = await startGateway({
      redisUrl: 'redis://127.0.0.1:1',
      waitForRedis: false,
      auth: {
        issuer: auth.issuer,
        audience: auth.audience,
        jwksUrl: auth.jwksUrl,
        denylist: { enabled: true, failClosed: true },
      },
      upstreams: { users: { instances: [upstream.url] } },
      routes: [{ id: 'users', prefix: '/users', upstream: 'users' }],
    });

    const token = auth.mint({ sub: 'u_down', jti: 'jti-down' });
    const response = await get(rawRedisDown, '/users/1', { authorization: `Bearer ${token}` });
    expect(response.statusCode).toBe(503);
    expect(response.json().code).toBe('AUTH_UNAVAILABLE');
  });
});
