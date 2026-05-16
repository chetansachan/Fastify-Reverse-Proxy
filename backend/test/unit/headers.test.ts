import { describe, expect, it } from 'vitest';
import type { FastifyRequest } from 'fastify';
import type { GatewayConfig, RouteConfig } from '../../src/config/types.js';
import { buildUpstreamHeaders, filterResponseHeaders, sanitizeForCache, stripSpoofableHeaders } from '../../src/gateway/headers.js';

const route = { id: 'users' } as RouteConfig;

function config(forwardAuthorization = false): GatewayConfig {
  return { auth: { forwardAuthorization } } as GatewayConfig;
}

function request(): FastifyRequest {
  return {
    id: 'req-123',
    ip: '203.0.113.9',
    protocol: 'https',
    hostname: 'gateway.local',
    headers: { host: 'gateway.local', authorization: 'Bearer secret' },
    user: { sub: 'u_1', roles: ['admin', 'customer'], email: 'ada@example.com' },
    gw: { forwardedFor: '198.51.100.1, 203.0.113.9' },
  } as unknown as FastifyRequest;
}

const inbound = {
  host: 'gateway.local',
  connection: 'keep-alive',
  'content-type': 'application/json',
  accept: 'application/json',
  authorization: 'Bearer secret',
  'x-user-id': 'forged-admin',
  'x-user-roles': 'superuser',
  'x-internal-role': 'root',
  'x-gateway-route': 'spoofed',
  'x-forwarded-for': '10.0.0.1',
  expect: '100-continue',
};

describe('request header sanitizing', () => {
  it('strips spoofable and hop-by-hop headers and sets trusted identity', () => {
    const headers = buildUpstreamHeaders(request(), inbound, route, config());
    expect(headers['x-user-id']).toBe('u_1');
    expect(headers['x-user-roles']).toBe('admin,customer');
    expect(headers['x-user-email']).toBe('ada@example.com');
    expect(headers['x-request-id']).toBe('req-123');
    expect(headers['x-gateway-route']).toBe('users');
    expect(headers['x-forwarded-for']).toBe('198.51.100.1, 203.0.113.9');
    expect(headers['x-forwarded-proto']).toBe('https');
    expect(headers.host).toBeUndefined();
    expect(headers.connection).toBeUndefined();
    expect(headers.expect).toBeUndefined();
    expect(headers.authorization).toBeUndefined();
    expect(headers['content-type']).toBe('application/json');
  });

  it('forwards authorization only when configured', () => {
    const headers = buildUpstreamHeaders(request(), inbound, route, config(true));
    expect(headers.authorization).toBe('Bearer secret');
  });

  it('ignores forged headers when the caller is anonymous', () => {
    const anonymous = { ...request(), user: null, gw: { forwardedFor: '198.51.100.1' } } as unknown as FastifyRequest;
    const headers = buildUpstreamHeaders(anonymous, inbound, route, config());
    expect(headers['x-user-id']).toBeUndefined();
    expect(headers['x-user-roles']).toBeUndefined();
  });

  it('removes spoofable headers in place', () => {
    const headers: Record<string, unknown> = { 'x-user-id': 'x', 'x-internal-a': 'y', 'x-gateway-b': 'z', 'x-forwarded-for': 'w', accept: '*/*' };
    stripSpoofableHeaders(headers);
    expect(headers).toEqual({ accept: '*/*' });
  });
});

describe('response header filtering', () => {
  it('drops hop-by-hop and gateway-managed headers but keeps payload metadata', () => {
    const headers = filterResponseHeaders({
      server: 'upstream',
      'x-powered-by': 'Express',
      'access-control-allow-origin': '*',
      connection: 'close',
      'content-type': 'application/json',
      'content-encoding': 'gzip',
      'set-cookie': ['a=b'],
      'x-cache': 'HIT',
      etag: '"v1"',
    });
    expect(headers['content-type']).toBe('application/json');
    expect(headers['content-encoding']).toBe('gzip');
    expect(headers['set-cookie']).toEqual(['a=b']);
    expect(headers.etag).toBe('"v1"');
    expect(headers.server).toBeUndefined();
    expect(headers['x-powered-by']).toBeUndefined();
    expect(headers['access-control-allow-origin']).toBeUndefined();
    expect(headers.connection).toBeUndefined();
    expect(headers['x-cache']).toBeUndefined();
  });

  it('sanitizes headers stored in the cache', () => {
    const stored = sanitizeForCache({
      'content-type': 'application/json',
      'content-length': '10',
      'set-cookie': ['a=b'],
      'cache-control': 'max-age=30',
      'x-request-id': 'r',
    });
    expect(stored).toEqual({ 'content-type': 'application/json', 'cache-control': 'max-age=30' });
  });
});
