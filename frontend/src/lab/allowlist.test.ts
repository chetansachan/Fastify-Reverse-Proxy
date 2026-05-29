import { describe, expect, it } from 'vitest';
import { isAllowedLabPath, routePrefixes } from './allowlist';
import type { GatewayConfigView } from '../admin/types';

const config = {
  routes: [{ prefix: '/users' }, { prefix: '/orders' }, { prefix: '/whoami' }],
} as GatewayConfigView;

describe('lab allowlist', () => {
  it('extracts route prefixes', () => {
    expect(routePrefixes(config)).toEqual(['/users', '/orders', '/whoami']);
    expect(routePrefixes(undefined)).toEqual([]);
  });

  it('allows configured prefixes and their subpaths', () => {
    expect(isAllowedLabPath('/users', ['/users'])).toBe(true);
    expect(isAllowedLabPath('/users/1', ['/users'])).toBe(true);
    expect(isAllowedLabPath('/nope', ['/users'])).toBe(true);
  });

  it('rejects other prefixes and absolute URLs', () => {
    expect(isAllowedLabPath('/admin/config', ['/users'])).toBe(false);
    expect(isAllowedLabPath('https://example.com', ['/users'])).toBe(false);
    expect(isAllowedLabPath('//example.com', ['/users'])).toBe(false);
  });
});
