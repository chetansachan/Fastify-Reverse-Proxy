import { describe, expect, it } from 'vitest';
import { buildUpstreamPath, joinPrefix, normalizePath, splitUrl, stripRoutePrefix } from '../../src/gateway/path.js';
import type { RouteConfig } from '../../src/config/types.js';

function route(overrides: Partial<RouteConfig> = {}): RouteConfig {
  return {
    id: 'users' as RouteConfig['id'],
    prefix: '/users',
    upstream: 'users' as RouteConfig['upstream'],
    methods: ['GET'],
    auth: 'required',
    roles: null,
    rateLimit: null,
    cache: null,
    bodyLimitBytes: null,
    timeoutMs: null,
    stripPrefix: false,
    addPrefix: null,
    ...overrides,
  };
}

describe('path handling', () => {
  it('splits paths from query strings', () => {
    expect(splitUrl('/users/1?x=1&y=2')).toEqual({ path: '/users/1', query: 'x=1&y=2' });
    expect(splitUrl('/users/1')).toEqual({ path: '/users/1', query: '' });
  });

  it('normalizes duplicate slashes and dot segments', () => {
    expect(normalizePath('/users//1')).toBe('/users/1');
    expect(normalizePath('/users/./1')).toBe('/users/1');
    expect(normalizePath('/users/2/../1')).toBe('/users/1');
    expect(normalizePath('/')).toBe('/');
  });

  it('encodes decoded segments once', () => {
    expect(normalizePath('/users/a%20b')).toBe('/users/a%20b');
    expect(normalizePath('/users/caf%C3%A9')).toBe('/users/caf%C3%A9');
  });

  it('rejects traversal and encoded separators', () => {
    expect(() => normalizePath('/../etc/passwd')).toThrow(/traversal/i);
    expect(() => normalizePath('/users/%2e%2e/1')).toThrow();
    expect(() => normalizePath('/users/a%2Fb')).toThrow(/Suspicious/);
    expect(() => normalizePath('/users/a%5Cb')).toThrow(/Suspicious/);
    expect(() => normalizePath('/users/%252e%252e')).toThrow(/Suspicious/);
    expect(() => normalizePath('/users/%zz')).toThrow(/Malformed/);
  });

  it('strips and adds prefixes', () => {
    expect(stripRoutePrefix('/users/1', '/users')).toBe('/1');
    expect(stripRoutePrefix('/users', '/users')).toBe('/');
    expect(stripRoutePrefix('/users/1', '/other')).toBe('/users/1');
    expect(joinPrefix('/v1', '/1')).toBe('/v1/1');
    expect(joinPrefix('/v1', '/')).toBe('/v1');
  });

  it('builds the upstream path with rewrites and preserves the query', () => {
    expect(buildUpstreamPath('/users/1?b=2&a=1', route())).toBe('/users/1?b=2&a=1');
    expect(buildUpstreamPath('/users//1/?b=2', route())).toBe('/users/1?b=2');
    expect(buildUpstreamPath('/users/1', route({ stripPrefix: true }))).toBe('/1');
    expect(buildUpstreamPath('/users/1', route({ addPrefix: '/v2' }))).toBe('/v2/users/1');
    expect(buildUpstreamPath('/users/1', route({ stripPrefix: true, addPrefix: '/v2' }))).toBe('/v2/1');
  });

  it('rejects non-absolute request paths', () => {
    expect(() => buildUpstreamPath('users/1', route())).toThrow(/absolute/);
  });
});
