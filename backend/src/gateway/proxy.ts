import type { IncomingHttpHeaders } from 'node:http';
import type { Readable } from 'node:stream';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { RouteConfig } from '../config/types.js';
import { createCacheTee } from '../cache/tee.js';
import { isResponseCacheable, responseTtlMs } from '../cache/cacheability.js';
import {
  GatewayError,
  UpstreamError,
  UpstreamTimeoutError,
  UpstreamUnavailableError,
} from '../shared/errors.js';
import { buildUpstreamHeaders, filterResponseHeaders, sanitizeForCache } from './headers.js';
import { buildUpstreamPath } from './path.js';
import { sendCachedEntry } from './policies/cache.policy.js';

interface UpstreamResponse {
  statusCode: number;
  headers: IncomingHttpHeaders;
  stream: Readable;
}

const IS_SERVERLESS = Boolean(process.env.VERCEL);

/**
 * Serverless runtimes settle the invocation as soon as the route handler's
 * promise resolves. A response body that is still being piped from the upstream
 * at that point is dropped, which is why proxied replies arrived empty on
 * Vercel. Hold the handler open until the response has actually been written.
 */
function settleAfterResponse(reply: FastifyReply, done: () => void): void {
  if (!IS_SERVERLESS || reply.raw.writableEnded) {
    done();
    return;
  }
  reply.raw.once('finish', done);
  reply.raw.once('close', done);
}

export function createProxyHandler(route: RouteConfig, app: FastifyInstance) {
  const upstream = app.upstreams.getOrThrow(route.upstream);
  const retryMethods = new Set<string>(upstream.config.retries.methods);
  const maxRetries = upstream.config.retries.max;
  const cache = route.cache;

  return async function proxyHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const context = request.gw!;
    context.routeId = route.id;
    context.upstream = route.upstream;

    app.retryBudget.recordRequest();

    const isRead = request.method === 'GET' || request.method === 'HEAD';
    if (cache?.invalidateOnWrite && !isRead) {
      await app.cache.bumpVersion(route.id);
    }

    const path = buildUpstreamPath(request.url, route);
    const canRetry = retryMethods.has(request.method) && maxRetries > 0;

    const settle = (): void => {
      if (context.cacheFillKey) {
        app.singleFlight.settle(context.cacheFillKey);
        context.cacheFillKey = null;
      }
    };

    const attempt = async (attemptNumber: number): Promise<void> => {
      const picked = upstream.pick();
      if (!picked.ok) {
        context.trace.push(`proxy=${picked.reason}`);
        settle();
        if (context.staleEntry) {
          sendCachedEntry(request, reply, context.staleEntry, 'STALE');
          return;
        }
        app.metrics.recordLoadShed(picked.reason);
        throw new UpstreamUnavailableError(`No usable instance for upstream "${route.upstream}"`, 5);
      }

      const instance = picked.instance;
      context.instanceUrl = instance.url;
      context.trace.push(`instance=${instance.url}`);
      instance.acquire();

      let released = false;
      const release = (): void => {
        if (!released) {
          released = true;
          instance.release();
        }
      };
      reply.raw.once('close', release);

      const startedAt = Date.now();
      const headerTimeoutMs = route.timeoutMs ?? upstream.config.timeouts.headersMs;

      try {
        await new Promise<void>((resolve, reject) => {
          let settled = false;

          const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            reject(new UpstreamTimeoutError());
          }, headerTimeoutMs);
          timer.unref?.();

          const settleOnce = (action: () => void): void => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            action();
          };

          reply.from(path, {
            getUpstream: () => instance.url,
            timeout: route.timeoutMs ?? undefined,
            rewriteRequestHeaders: (_request, headers) =>
              buildUpstreamHeaders(request, headers, route, app.gatewayConfig),
            rewriteHeaders: (headers) => filterResponseHeaders(headers),
            onResponse: (_upstreamRequest, _reply, res: UpstreamResponse) => {
              if (settled) {
                res.stream.destroy();
                return;
              }
              const durationMs = Date.now() - startedAt;
              context.upstreamMs = durationMs;
              context.trace.push(`upstream=${res.statusCode}`);
              instance.breaker.recordStatus(res.statusCode);
              app.metrics.observeUpstream(upstream.name, instance.url, durationMs);

              res.stream.once('end', release);
              res.stream.once('close', release);

              if (res.statusCode >= 500 && context.staleEntry && context.cacheFillKey) {
                release();
                res.stream.destroy();
                context.trace.push('proxy=stale');
                settle();
                sendCachedEntry(request, reply, context.staleEntry, 'STALE');
                settleAfterResponse(reply, () => settleOnce(resolve));
                return;
              }

              let cacheDone: Promise<void> | null = null;
              if (cache && context.cacheFillKey) {
                cacheDone = sendWithCacheTee(route, app, request, reply, res);
              } else {
                if (cache) reply.header('x-cache', context.cacheStatus ?? 'MISS');
                reply.send(res.stream);
              }
              settleAfterResponse(reply, () => {
                if (!cacheDone) {
                  settleOnce(resolve);
                  return;
                }
                void Promise.race([
                  cacheDone,
                  new Promise<void>((done) => {
                    setTimeout(done, 2_000).unref?.();
                  }),
                ]).finally(() => settleOnce(resolve));
              });
            },
            onError: (_reply, { error }) => {
              settleOnce(() => reject(error));
            },
          });
        });
      } catch (error) {
        if (error instanceof GatewayError && !(error instanceof UpstreamTimeoutError)) {
          release();
          settle();
          throw error;
        }

        instance.breaker.recordFailure();
        release();

        if (canRetry && attemptNumber < maxRetries && !reply.sent && app.retryBudget.tryRetry()) {
          context.retries += 1;
          app.metrics.recordRetry(upstream.name);
          await attempt(attemptNumber + 1);
          return;
        }

        if (context.staleEntry) {
          settle();
          sendCachedEntry(request, reply, context.staleEntry, 'STALE');
          return;
        }

        settle();
        const mapped = mapUpstreamError(error);
        context.trace.push(`proxy=${mapped.statusCode}`);
        throw mapped;
      }
    };

    try {
      await attempt(0);
    } catch (error) {
      settle();
      throw error;
    }
  };
}

function sendWithCacheTee(
  route: RouteConfig,
  app: FastifyInstance,
  request: FastifyRequest,
  reply: FastifyReply,
  res: UpstreamResponse,
): Promise<void> {
  const context = request.gw!;
  const cache = route.cache!;
  const key = context.cacheFillKey!;

  let resolveDone: () => void = () => {};
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  let settled = false;
  const finish = (): void => {
    if (settled) return;
    settled = true;
    app.singleFlight.settle(key);
    if (context.cacheFillKey === key) context.cacheFillKey = null;
    resolveDone();
  };

  reply.header('x-cache', context.cacheStatus ?? 'MISS');

  if (!isResponseCacheable(cache, res.statusCode, res.headers)) {
    finish();
    reply.send(res.stream);
    return done;
  }

  const ttlMs = responseTtlMs(cache, res.headers);
  const storedAt = Date.now();
  const headers = sanitizeForCache(res.headers);
  const rawEtag = res.headers.etag;
  const etag = Array.isArray(rawEtag) ? (rawEtag[0] ?? null) : (rawEtag ?? null);

  const tee = createCacheTee(cache.maxBodyBytes, ({ body }) => {
    void (async () => {
      try {
        if (body) {
          await app.cache.set(
            key,
            {
              meta: {
                statusCode: res.statusCode,
                headers,
                storedAt,
                freshUntil: storedAt + ttlMs,
                etag,
              },
              body,
            },
            ttlMs + cache.staleIfErrorMs,
          );
        }
      } finally {
        finish();
      }
    })();
  });

  res.stream.on('error', (error) => tee.destroy(error));
  res.stream.pipe(tee);
  reply.send(tee);
  return done;
}

function mapUpstreamError(error: unknown): GatewayError {
  let current: unknown = error;
  for (let depth = 0; current && depth < 5; depth += 1) {
    if (current instanceof GatewayError) return current;
    current = (current as { cause?: unknown }).cause;
  }

  const err = error as { statusCode?: number; code?: string; cause?: { code?: string } };
  const code = String(err.code ?? err.cause?.code ?? '');
  if (err.statusCode === 504 || code.includes('TIMEOUT') || code === 'UND_ERR_HEADERS_TIMEOUT') {
    return new UpstreamTimeoutError();
  }
  return new UpstreamError();
}
