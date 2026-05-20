// [fastify-proxy]: draft implementation v1
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { RouteConfig } from '../../config/types.js';
import type { CacheEntry } from '../../cache/types.js';
import { buildCacheKey } from '../../cache/key.js';
import { etagMatches, isRequestCacheable } from '../../cache/cacheability.js';
import { waitWithTimeout } from '../../cache/single-flight.js';
import { normalizePath, splitUrl } from '../path.js';
import type { CacheStatus } from '../context.js';

const FOLLOWER_TIMEOUT_MS = 1_000;

export function cacheLookupPolicy(route: RouteConfig, app: FastifyInstance) {
  const cache = route.cache!;

  const markCache = (context: NonNullable<FastifyRequest['gw']>, value: string): void => {
    const index = context.trace.findIndex((entry) => entry.startsWith('cache='));
    if (index >= 0) context.trace[index] = `cache=${value}`;
    else context.trace.push(`cache=${value}`);
  };

  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const context = request.gw!;
    context.cacheStatus = 'BYPASS';
    markCache(context, 'bypass');

    if (!isRequestCacheable(cache, { method: request.method, headers: request.headers })) return;
    if (cache.vary.includes('user') && !context.userId) return;

    const { path, query } = splitUrl(request.url);
    const normalizedPath = normalizePath(path);
    const version = await app.cache.getVersion(route.id);
    if (!app.cache.isAvailable()) {
      context.cacheStatus = 'BYPASS';
      markCache(context, 'bypass');
      return;
    }

    const key = buildCacheKey({
      prefix: app.gatewayConfig.redis.keyPrefix,
      routeId: route.id,
      version,
      method: request.method,
      path: normalizedPath,
      query,
      vary: cache.vary,
      userId: context.userId,
      headers: request.headers,
    });
    context.cacheKey = key;

    const entry = await app.cache.get(key);
    if (!app.cache.isAvailable()) {
      context.cacheStatus = 'BYPASS';
      markCache(context, 'bypass');
      return;
    }

    if (entry) {
      if (entry.meta.freshUntil > Date.now()) {
        sendCachedEntry(request, reply, entry, 'HIT');
        return;
      }
      context.staleEntry = entry;
    }

    const ticket = app.singleFlight.begin(key);
    if (!ticket.leader) {
      const outcome = await waitWithTimeout(ticket.wait, FOLLOWER_TIMEOUT_MS);
      if (outcome === 'settled') {
        const filled = await app.cache.get(key);
        if (filled && filled.meta.freshUntil > Date.now()) {
          sendCachedEntry(request, reply, filled, 'HIT');
          return;
        }
        if (filled) context.staleEntry = filled;
      } else {
        const retryTicket = app.singleFlight.begin(key);
        if (retryTicket.leader) context.cacheFillKey = key;
      }
    } else {
      context.cacheFillKey = key;
    }

    context.cacheStatus = 'MISS';
    markCache(context, 'miss');
    reply.header('x-cache', 'MISS');
  };
}

export function sendCachedEntry(
  request: FastifyRequest,
  reply: FastifyReply,
  entry: CacheEntry,
  status: CacheStatus,
): void {
  const context = request.gw;
  if (context) {
    context.cacheStatus = status;
    const index = context.trace.findIndex((entry) => entry.startsWith('cache='));
    if (index >= 0) context.trace[index] = `cache=${status.toLowerCase()}`;
    else context.trace.push(`cache=${status.toLowerCase()}`);
  }

  for (const [name, value] of Object.entries(entry.meta.headers)) {
    reply.header(name, value);
  }

  reply.code(entry.meta.statusCode);
  reply.header('x-cache', status);
  reply.header('age', String(Math.max(0, Math.floor((Date.now() - entry.meta.storedAt) / 1000))));

  if (etagMatches(request.headers['if-none-match'], entry.meta.etag)) {
    reply.code(304).removeHeader('content-length').send();
    return;
  }

  reply.header('content-length', String(entry.body.length));
  reply.send(entry.body);
}
