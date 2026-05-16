import { BadRequestError } from '../shared/errors.js';
import type { RouteConfig } from '../config/types.js';

export interface ParsedUrl {
  path: string;
  query: string;
}

export function splitUrl(rawUrl: string): ParsedUrl {
  const index = rawUrl.indexOf('?');
  if (index === -1) return { path: rawUrl, query: '' };
  return { path: rawUrl.slice(0, index), query: rawUrl.slice(index + 1) };
}

export function normalizePath(rawPath: string): string {
  if (!rawPath.startsWith('/')) {
    throw new BadRequestError('Request path must be absolute');
  }

  const output: string[] = [];
  for (const rawSegment of rawPath.split('/')) {
    if (rawSegment === '') continue;

    if (/%2e|%2f|%5c|%00/i.test(rawSegment)) {
      throw new BadRequestError('Suspicious characters in the request path');
    }

    let decoded: string;
    try {
      decoded = decodeURIComponent(rawSegment);
    } catch {
      throw new BadRequestError('Malformed percent-encoding in the request path');
    }

    if (decoded === '.' || decoded === '') continue;

    if (decoded === '..') {
      if (output.length === 0) {
        throw new BadRequestError('Path traversal is not allowed');
      }
      output.pop();
      continue;
    }

    if (/[/\\\0]/.test(decoded) || decoded.includes('%')) {
      throw new BadRequestError('Suspicious characters in the request path');
    }

    output.push(encodeURIComponent(decoded));
  }

  return `/${output.join('/')}`;
}

export function stripRoutePrefix(path: string, prefix: string): string {
  const prefixSegments = prefix.split('/').filter(Boolean);
  const pathSegments = path.split('/').filter(Boolean);
  if (prefixSegments.every((segment, index) => pathSegments[index] === segment)) {
    pathSegments.splice(0, prefixSegments.length);
  }
  return `/${pathSegments.join('/')}`;
}

export function joinPrefix(prefix: string, path: string): string {
  const base = prefix.endsWith('/') ? prefix.slice(0, -1) : prefix;
  if (path === '/') return base || '/';
  return `${base}${path}`;
}

export function buildUpstreamPath(requestUrl: string, route: RouteConfig): string {
  const { path, query } = splitUrl(requestUrl);
  let target = normalizePath(path);
  if (route.stripPrefix) {
    target = stripRoutePrefix(target, route.prefix);
  }
  if (route.addPrefix) {
    target = joinPrefix(route.addPrefix, target);
  }
  return query ? `${target}?${query}` : target;
}
