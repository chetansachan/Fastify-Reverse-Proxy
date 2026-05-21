// [fastify-proxy]: draft implementation v1
import { Readable } from 'node:stream';
import type { AddressInfo } from 'node:net';
import { request } from 'undici';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startAuthServer, type AuthServer } from '../helpers/auth-server.js';
import { startGateway, type TestGateway } from '../helpers/gateway.js';
import { startUpstream, type TestUpstream } from '../helpers/upstream.js';

const redisUrl = process.env.TEST_REDIS_URL ?? '';
const suite = redisUrl ? describe : describe.skip;

suite('proxy integration', () => {
  let upstream: TestUpstream;
  let auth: AuthServer;
  let gw: TestGateway;
  let token: string;

  beforeAll(async () => {
    upstream = await startUpstream('users-1');
    auth = await startAuthServer();
    gw = await startGateway({
      redisUrl,
      auth: { issuer: auth.issuer, audience: auth.audience, jwksUrl: auth.jwksUrl },
      upstreams: { users: { instances: [upstream.url] } },
      routes: [
        { id: 'users', prefix: '/users', upstream: 'users' },
        {
          id: 'echo',
          prefix: '/echo',
          upstream: 'users',
          auth: 'none',
          methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
        },
        { id: 'slow', prefix: '/slow', upstream: 'users', auth: 'none', timeoutMs: 100 },
        { id: 'binary', prefix: '/binary', upstream: 'users', auth: 'none' },
        { id: 'headers', prefix: '/whoami', upstream: 'users', auth: 'none' },
        {
          id: 'limited',
          prefix: '/limited',
          upstream: 'users',
          auth: 'none',
          methods: ['POST'],
          stripPrefix: true,
          addPrefix: '/echo',
          bodyLimit: '100B',
        },
      ],
    });
    token = auth.mint({ sub: 'u_proxy' });
  });

  afterAll(async () => {
    await gw?.close();
    await upstream?.close();
    await auth?.close();
  });

  it('proxies methods, paths and query strings', async () => {
    const body = JSON.stringify({ hello: 'world' });
    const response = await gw.app.inject({
      method: 'POST',
      url: '/echo?b=2&a=1',
      payload: body,
      headers: { 'content-type': 'application/json' },
    });
    expect(response.statusCode).toBe(200);
    const echoed = response.json();
    expect(echoed.method).toBe('POST');
    expect(echoed.url).toBe('/echo?b=2&a=1');
    expect(echoed.bodyLength).toBe(Buffer.byteLength(body));
    expect(Buffer.from(echoed.body, 'base64').toString()).toBe(body);
    expect(echoed.contentLength).toBe(String(Buffer.byteLength(body)));
  });

  it('streams binary responses without alteration', async () => {
    const response = await gw.app.inject({ method: 'GET', url: '/binary' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('application/octet-stream');
    expect(response.rawPayload).toHaveLength(256);
    expect([...response.rawPayload]).toEqual(Array.from({ length: 256 }, (_value, index) => index));
  });

  it('proxies large bodies within the limit', async () => {
    const payload = 'x'.repeat(500 * 1024);
    const response = await gw.app.inject({
      method: 'POST',
      url: '/echo',
      payload,
      headers: { 'content-type': 'text/plain' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().bodyLength).toBe(payload.length);
  });

  it('requires authentication on protected routes', async () => {
    const response = await gw.app.inject({ method: 'GET', url: '/users/1' });
    expect(response.statusCode).toBe(401);
    expect(response.headers['x-gateway-error']).toBe('true');
    expect(response.headers['www-authenticate']).toContain('Bearer');
    expect(response.json()).toMatchObject({ code: 'INVALID_TOKEN' });
  });

  it('proxies authenticated requests and attaches identity headers', async () => {
    const response = await gw.app.inject({
      method: 'GET',
      url: '/users/1?include=posts',
      headers: { authorization: `Bearer ${token}`, 'x-user-id': 'forged-admin' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ id: '1', instance: 'users-1', userId: 'u_proxy' });
  });

  it('returns a structured 404 for unknown routes', async () => {
    const response = await gw.app.inject({ method: 'GET', url: '/does-not-exist' });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ statusCode: 404, code: 'ROUTE_NOT_FOUND' });
    expect(response.headers['x-gateway-error']).toBe('true');
  });

  it('returns 404 for methods that are not routed', async () => {
    const response = await gw.app.inject({
      method: 'DELETE',
      url: '/users/1',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(404);
  });

  it('tolerates trailing and duplicate slashes', async () => {
    const trailing = await gw.app.inject({
      method: 'GET',
      url: '/users/1/',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(trailing.statusCode).toBe(200);

    const duplicate = await gw.app.inject({
      method: 'GET',
      url: '/users//1',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(duplicate.statusCode).toBe(200);
  });

  it('preserves a valid inbound request id and replaces an invalid one', async () => {
    const kept = await gw.app.inject({
      method: 'GET',
      url: '/whoami',
      headers: { 'x-request-id': 'abcdefgh12' },
    });
    expect(kept.statusCode).toBe(200);
    expect(kept.headers['x-request-id']).toBe('abcdefgh12');
    expect(kept.json().requestId).toBe('abcdefgh12');

    const replaced = await gw.app.inject({
      method: 'GET',
      url: '/whoami',
      headers: { 'x-request-id': 'bad id!' },
    });
    expect(replaced.headers['x-request-id']).not.toBe('bad id!');
    expect(replaced.headers['x-request-id']).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(replaced.json().requestId).toBe(replaced.headers['x-request-id']);
  });

  it('forwards no spoofable identity headers', async () => {
    const response = await gw.app.inject({
      method: 'GET',
      url: '/whoami',
      headers: { 'x-user-id': 'forged', 'x-internal-role': 'root', 'x-gateway-route': 'fake' },
    });
    expect(response.statusCode).toBe(200);
    const echoed = response.json();
    expect(echoed.userId).toBeNull();
    expect(echoed.gatewayRoute).toBe('headers');
    expect(echoed.roles).toBeNull();
  });

  it('maps upstream timeouts to 504', async () => {
    const response = await gw.app.inject({ method: 'GET', url: '/slow?ms=500' });
    expect(response.statusCode).toBe(504);
    expect(response.json()).toMatchObject({ code: 'UPSTREAM_TIMEOUT' });
  });

  it('enforces the per-route body limit', async () => {
    const before = upstream.callCount('/echo');
    const declared = await gw.app.inject({
      method: 'POST',
      url: '/limited',
      payload: 'x'.repeat(200),
      headers: { 'content-type': 'text/plain' },
    });
    expect(declared.statusCode).toBe(413);
    expect(declared.json()).toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
    expect(upstream.callCount('/echo')).toBe(before);

    const accepted = await gw.app.inject({
      method: 'POST',
      url: '/limited',
      payload: 'ok',
      headers: { 'content-type': 'text/plain' },
    });
    expect(accepted.statusCode).toBe(200);
  });

  it('enforces the body limit on chunked uploads', async () => {
    await gw.app.listen({ port: 0, host: '127.0.0.1' });
    const address = gw.app.server.address() as AddressInfo;
    const before = upstream.callCount('/echo');

    const response = await request(`http://127.0.0.1:${address.port}/limited`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: Readable.from([Buffer.alloc(150, 1)]),
    });
    const text = await response.body.text();
    expect(response.statusCode).toBe(413);
    expect(text).toContain('PAYLOAD_TOO_LARGE');
    expect(upstream.callCount('/echo')).toBe(before);
  });

  it('serves CORS preflight before authentication', async () => {
    const corsGateway = await startGateway({
      redisUrl,
      auth: { issuer: auth.issuer, audience: auth.audience, jwksUrl: auth.jwksUrl },
      server: { cors: { origins: ['https://app.test'], credentials: false } },
      upstreams: { users: { instances: [upstream.url] } },
      routes: [{ id: 'users', prefix: '/users', upstream: 'users' }],
    });

    try {
      const response = await corsGateway.app.inject({
        method: 'OPTIONS',
        url: '/users/1',
        headers: {
          origin: 'https://app.test',
          'access-control-request-method': 'GET',
          'access-control-request-headers': 'authorization',
        },
      });
      expect(response.statusCode).toBe(204);
      expect(response.headers['access-control-allow-origin']).toBe('https://app.test');
    } finally {
      await corsGateway.close();
    }
  });

  it('supports HEAD requests without a body', async () => {
    const response = await gw.app.inject({ method: 'HEAD', url: '/binary' });
    expect(response.statusCode).toBe(200);
    expect(response.rawPayload).toHaveLength(0);
    expect(response.headers['content-length']).toBe('256');
  });
});
