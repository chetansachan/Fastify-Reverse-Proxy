import type { GatewayConfigView } from '../admin/types';

export function routePrefixes(config: GatewayConfigView | undefined): string[] {
  return config?.routes.map((route) => route.prefix) ?? [];
}

export function isAllowedLabPath(path: string, prefixes: readonly string[]): boolean {
  if (!path.startsWith('/') || path.startsWith('//')) return false;
  if (path === '/nope') return true;
  if (prefixes.length === 0) return true;
  return prefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}
