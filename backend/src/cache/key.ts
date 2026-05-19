import { createHash } from 'node:crypto';

export interface CacheKeyInput {
  prefix: string;
  routeId: string;
  version: number;
  method: string;
  path: string;
  query: string;
  vary: readonly string[];
  userId?: string | null;
  headers?: Record<string, string | string[] | undefined>;
}

export function hashPath(path: string, query: string): string {
  const params = new URLSearchParams(query);
  const sorted = [...params.entries()]
    .sort(([keyA, valueA], [keyB, valueB]) => (keyA === keyB ? valueA.localeCompare(valueB) : keyA.localeCompare(keyB)))
    .map(([key, value]) => `${key}=${value}`)
    .join('&');
  return createHash('sha1').update(sorted ? `${path}?${sorted}` : path).digest('hex');
}

export function varyHash(input: CacheKeyInput): string {
  if (input.vary.length === 0 || input.vary.includes('none')) {
    return 'shared';
  }
  const parts: string[] = [];
  for (const key of [...input.vary].sort()) {
    if (key === 'user') {
      parts.push(`user=${input.userId ?? 'anonymous'}`);
    } else if (key === 'accept') {
      parts.push(`accept=${headerValue(input.headers, 'accept') ?? '*/*'}`);
    } else if (key === 'accept-encoding') {
      parts.push(`accept-encoding=${normalizeEncoding(headerValue(input.headers, 'accept-encoding'))}`);
    } else {
      parts.push(`${key}=${headerValue(input.headers, key) ?? ''}`);
    }
  }
  return createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 16);
}

export function buildCacheKey(input: CacheKeyInput): string {
  return [
    `${input.prefix}cache`,
    'v1',
    input.routeId,
    String(input.version),
    input.method.toUpperCase(),
    hashPath(input.path, input.query),
    varyHash(input),
  ].join(':');
}

export function metaKey(key: string): string {
  return `${key}:m`;
}

export function versionKey(prefix: string, routeId: string): string {
  return `${prefix}cache:ver:${routeId}`;
}

function headerValue(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string,
): string | undefined {
  if (!headers) return undefined;
  const value = headers[name];
  return Array.isArray(value) ? value.join(',') : value;
}

export function normalizeEncoding(value: string | undefined): 'identity' | 'br' | 'gzip' {
  if (!value) return 'identity';
  const lower = value.toLowerCase();
  if (lower.includes('br')) return 'br';
  if (lower.includes('gzip')) return 'gzip';
  return 'identity';
}
