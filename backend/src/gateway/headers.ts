// [fastify-proxy]: draft implementation v1
import type { IncomingHttpHeaders } from 'node:http';
import type { FastifyRequest } from 'fastify';
import type { GatewayConfig, RouteConfig } from '../config/types.js';

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

const BLOCKED_REQUEST_HEADERS = new Set([...HOP_BY_HOP, 'expect', 'host', 'authorization']);

const GATEWAY_MANAGED_RESPONSE_HEADERS = new Set([
  'server',
  'x-powered-by',
  'x-request-id',
  'x-cache',
  'age',
  'x-gateway-error',
  'x-content-type-options',
  'x-frame-options',
  'x-dns-prefetch-control',
  'x-download-options',
  'x-permitted-cross-domain-policies',
  'referrer-policy',
  'strict-transport-security',
  'cross-origin-opener-policy',
  'cross-origin-resource-policy',
  'cross-origin-embedder-policy',
]);

const INTERNAL_HEADER_PREFIXES = ['x-user-', 'x-internal-', 'x-gateway-'];

export function isSpoofableHeader(name: string): boolean {
  const lower = name.toLowerCase();
  return INTERNAL_HEADER_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

export function stripSpoofableHeaders(headers: Record<string, unknown>): void {
  for (const name of Object.keys(headers)) {
    if (isSpoofableHeader(name)) {
      delete headers[name];
    }
  }
  delete headers['x-forwarded-for'];
  delete headers['x-forwarded-proto'];
  delete headers['x-forwarded-host'];
}

export function buildUpstreamHeaders(
  request: FastifyRequest,
  inbound: IncomingHttpHeaders,
  route: RouteConfig,
  config: GatewayConfig,
): IncomingHttpHeaders {
  const headers: IncomingHttpHeaders = {};

  for (const [name, value] of Object.entries(inbound)) {
    if (value === undefined) continue;
    const lower = name.toLowerCase();
    if (BLOCKED_REQUEST_HEADERS.has(lower)) continue;
    if (lower.startsWith('x-forwarded-')) continue;
    if (isSpoofableHeader(lower)) continue;
    headers[lower] = value;
  }

  if (config.auth.forwardAuthorization && request.headers.authorization) {
    headers.authorization = request.headers.authorization;
  }

  headers['x-request-id'] = request.id;
  headers['x-forwarded-for'] = request.gw?.forwardedFor ?? request.ip;
  headers['x-forwarded-proto'] = request.protocol;
  headers['x-forwarded-host'] = request.headers.host ?? request.hostname;
  headers['x-gateway-route'] = route.id;

  const user = request.user;
  if (user && typeof user.sub === 'string') {
    headers['x-user-id'] = user.sub;
    if (Array.isArray(user.roles) && user.roles.length > 0) {
      headers['x-user-roles'] = user.roles.join(',');
    }
    if (typeof user.email === 'string') {
      headers['x-user-email'] = user.email;
    }
  }

  return headers;
}

export function filterResponseHeaders(headers: IncomingHttpHeaders): IncomingHttpHeaders {
  const filtered: IncomingHttpHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    const lower = name.toLowerCase();
    if (HOP_BY_HOP.has(lower)) continue;
    if (GATEWAY_MANAGED_RESPONSE_HEADERS.has(lower)) continue;
    if (lower.startsWith('access-control-')) continue;
    filtered[lower] = value;
  }
  return filtered;
}

export function sanitizeForCache(headers: IncomingHttpHeaders): Record<string, string | string[]> {
  const stored: Record<string, string | string[]> = {};
  const excluded = new Set(['content-length', 'set-cookie', 'connection', 'transfer-encoding', 'date']);
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    const lower = name.toLowerCase();
    if (excluded.has(lower) || GATEWAY_MANAGED_RESPONSE_HEADERS.has(lower) || HOP_BY_HOP.has(lower)) {
      continue;
    }
    stored[lower] = value;
  }
  return stored;
}
