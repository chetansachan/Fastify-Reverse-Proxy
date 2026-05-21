// [fastify-proxy]: draft implementation v1
import { timingSafeEqual } from 'node:crypto';
import type { Readable } from 'node:stream';
import fp from 'fastify-plugin';
import { Type } from '@sinclair/typebox';
import { stringify } from 'yaml';
import { request as undiciRequest } from 'undici';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { GatewayConfig } from '../config/types.js';
import { formatDuration } from '../shared/duration.js';
import { ConfigError } from '../config/errors.js';
import { parseConfigSource } from '../config/load.js';
import { BadRequestError, ForbiddenError, GatewayError } from '../shared/errors.js';
import type { RequestEvent } from '../observability/event-bus.js';

const HealthSchema = Type.Object({
  status: Type.Union([Type.Literal('ok'), Type.Literal('degraded'), Type.Literal('down')]),
  redis: Type.Union([Type.Literal('ok'), Type.Literal('down')]),
  uptimeSec: Type.Number(),
  upstreams: Type.Record(Type.String(), Type.Any()),
});

const ReadyzSchema = Type.Object({
  status: Type.Union([Type.Literal('ok'), Type.Literal('degraded'), Type.Literal('unavailable')]),
  redis: Type.Union([Type.Literal('ok'), Type.Literal('down')]),
});

const LivezSchema = Type.Object({ status: Type.Literal('ok') });

const MAX_ADMIN_BODY_BYTES = 512 * 1024;

function tokenMatches(provided: string | string[] | undefined, expected: string): boolean {
  const value = Array.isArray(provided) ? provided[0] : provided;
  if (!value || value.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(value), Buffer.from(expected));
}

function adminGuard(app: FastifyInstance) {
  return async (request: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    if (!app.adminToken) return;
    if (!tokenMatches(request.headers['x-admin-token'], app.adminToken)) {
      throw new ForbiddenError('A valid admin token is required');
    }
  };
}

async function readJson(request: FastifyRequest): Promise<unknown> {
  const payload = request.body as Readable | undefined;
  if (!payload || typeof payload.on !== 'function') return null;

  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of payload) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += buffer.length;
    if (size > MAX_ADMIN_BODY_BYTES) {
      throw new GatewayError(413, 'PAYLOAD_TOO_LARGE', 'Admin request body is too large');
    }
    chunks.push(buffer);
  }

  if (size === 0) return null;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new BadRequestError('Admin request body must be valid JSON');
  }
}

function redactRedisUrl(raw: string): string {
  try {
    const url = new URL(raw);
    if (url.password) url.password = '***';
    return url.toString();
  } catch {
    return '[invalid]';
  }
}

function publicConfig(config: GatewayConfig) {
  return {
    sourcePath: config.sourcePath,
    server: config.server,
    auth: {
      issuer: config.auth.issuer,
      audience: config.auth.audience,
      algorithms: config.auth.algorithms,
      clockToleranceSec: config.auth.clockToleranceSec,
      denylist: config.auth.denylist,
      forwardAuthorization: config.auth.forwardAuthorization,
      jwksConfigured: Boolean(config.auth.jwksUrl),
    },
    redis: {
      keyPrefix: config.redis.keyPrefix,
      url: redactRedisUrl(config.redis.url),
    },
    admin: {
      demoMode: config.admin.demoMode,
      tokenRequired: Boolean(config.admin.token),
    },
    upstreams: Object.fromEntries(
      [...config.upstreams.entries()].map(([name, upstream]) => [
        name,
        {
          strategy: upstream.strategy,
          instances: upstream.instances.map((instance) => ({ url: instance.url, weight: instance.weight })),
          timeouts: upstream.timeouts,
          healthCheck: upstream.healthCheck,
          circuitBreaker: upstream.circuitBreaker,
          retries: upstream.retries,
        },
      ]),
    ),
    routes: config.routes.map((route) => ({
      id: route.id,
      prefix: route.prefix,
      upstream: route.upstream,
      methods: route.methods,
      auth: route.auth,
      roles: route.roles,
      rateLimit: route.rateLimit,
      cache: route.cache,
      bodyLimitBytes: route.bodyLimitBytes,
      timeoutMs: route.timeoutMs,
      stripPrefix: route.stripPrefix,
      addPrefix: route.addPrefix,
    })),
  };
}

function yamlConfig(config: GatewayConfig): Record<string, unknown> {
  return {
    server: {
      port: config.server.port,
      host: config.server.host,
      trustProxy: config.server.trustProxy,
      globalRateLimit: {
        max: config.server.globalRateLimit.max,
        window: formatDuration(config.server.globalRateLimit.windowMs),
      },
      requestTimeoutMs: config.server.requestTimeoutMs,
      keepAliveTimeoutMs: config.server.keepAliveTimeoutMs,
      headersTimeoutMs: config.server.headersTimeoutMs,
      bodyLimit: `${config.server.bodyLimitBytes}B`,
      drainDelayMs: config.server.drainDelayMs,
      cors: {
        origins: [...config.server.cors.origins],
        credentials: config.server.cors.credentials,
      },
      underPressure: { ...config.server.underPressure },
    },
    auth: {
      issuer: config.auth.issuer,
      audience: config.auth.audience,
      jwks: config.auth.jwksUrl,
      algorithms: [...config.auth.algorithms],
      clockToleranceSec: config.auth.clockToleranceSec,
      denylist: { ...config.auth.denylist },
      forwardAuthorization: config.auth.forwardAuthorization,
    },
    redis: {
      url: redactRedisUrl(config.redis.url),
      keyPrefix: config.redis.keyPrefix,
    },
    admin: { demoMode: config.admin.demoMode },
    upstreams: Object.fromEntries(
      [...config.upstreams.entries()].map(([name, upstream]) => [
        name,
        {
          strategy: upstream.strategy,
          instances: upstream.instances.map((instance) => ({ url: instance.url, weight: instance.weight })),
          timeouts: { ...upstream.timeouts },
          healthCheck: { ...upstream.healthCheck },
          circuitBreaker: {
            window: formatDuration(upstream.circuitBreaker.windowMs),
            minRequests: upstream.circuitBreaker.minRequests,
            failureRate: upstream.circuitBreaker.failureRate,
            openFor: formatDuration(upstream.circuitBreaker.openForMs),
            halfOpenProbes: upstream.circuitBreaker.halfOpenProbes,
          },
          retries: { max: upstream.retries.max, methods: [...upstream.retries.methods] },
        },
      ]),
    ),
    routes: config.routes.map((route) => ({
      id: route.id,
      prefix: route.prefix,
      upstream: route.upstream,
      methods: [...route.methods],
      auth: route.auth,
      ...(route.roles ? { roles: [...route.roles] } : {}),
      ...(route.rateLimit
        ? {
            rateLimit: {
              max: route.rateLimit.max,
              window: formatDuration(route.rateLimit.windowMs),
              key: route.rateLimit.key,
            },
          }
        : {}),
      ...(route.cache
        ? {
            cache: {
              ttl: formatDuration(route.cache.ttlMs),
              staleIfError: formatDuration(route.cache.staleIfErrorMs),
              vary: [...route.cache.vary],
              maxBodyBytes: `${route.cache.maxBodyBytes}B`,
              invalidateOnWrite: route.cache.invalidateOnWrite,
              cacheableStatuses: [...route.cache.cacheableStatuses],
            },
          }
        : {}),
      ...(route.bodyLimitBytes ? { bodyLimit: `${route.bodyLimitBytes}B` } : {}),
      ...(route.timeoutMs ? { timeoutMs: route.timeoutMs } : {}),
      stripPrefix: route.stripPrefix,
      ...(route.addPrefix ? { addPrefix: route.addPrefix } : {}),
    })),
  };
}

function chaosTargets(app: FastifyInstance): { upstream: string; url: string }[] {
  return app.upstreams
    .all()
    .flatMap((upstream) => upstream.instances.map((instance) => ({ upstream: upstream.name, url: instance.url })));
}

interface ChaosState {
  failRate?: number;
  latencyMs?: number;
  down?: boolean;
}

async function readChaosState(url: string): Promise<ChaosState | null> {
  try {
    const response = await undiciRequest(`${url}/stats`, {
      method: 'GET',
      headersTimeout: 1_000,
      bodyTimeout: 1_000,
    });
    if (response.statusCode !== 200) {
      await response.body.dump();
      return null;
    }
    const body = (await response.body.json()) as { chaos?: ChaosState };
    return body.chaos ?? null;
  } catch {
    return null;
  }
}

export default fp(
  async (app, _opts: { config: GatewayConfig }) => {
    const guard = adminGuard(app);

    app.get('/livez', { schema: { response: { 200: LivezSchema } } }, async () => ({ status: 'ok' as const }));

    app.get(
      '/readyz',
      { schema: { response: { 200: ReadyzSchema, 503: ReadyzSchema } } },
      async (request, reply) => {
        const redisOk = await app.cache.ping();
        const ready = !app.isShuttingDown && app.healthChecker.hasCompletedInitialRound;
        const body = {
          status: ready ? (redisOk ? ('ok' as const) : ('degraded' as const)) : ('unavailable' as const),
          redis: redisOk ? ('ok' as const) : ('down' as const),
        };
        if (!ready) reply.code(503);
        request.log.debug({ ready, redisOk }, 'readiness probe');
        return body;
      },
    );

    app.get('/health', { preHandler: guard, schema: { response: { 200: HealthSchema } } }, async () => {
      const snapshot = app.upstreams.snapshot();
      const redisOk = await app.cache.ping();
      return {
        status: app.isShuttingDown ? ('down' as const) : snapshot.status,
        redis: redisOk ? ('ok' as const) : ('down' as const),
        uptimeSec: Math.round(process.uptime()),
        upstreams: snapshot.upstreams,
      };
    });

    app.get('/metrics', { preHandler: guard }, async (_request, reply) => {
      reply.type(app.metrics.registry.contentType);
      return app.metrics.render();
    });

    app.get('/admin/upstreams', { preHandler: guard }, async () => app.upstreams.snapshot());

    app.get('/admin/config', { preHandler: guard }, async () => publicConfig(app.gatewayConfig));

    app.get('/admin/config/yaml', { preHandler: guard }, async () => ({
      yaml: stringify(yamlConfig(app.gatewayConfig), { lineWidth: 0 }),
    }));

    app.post('/admin/config/validate', { preHandler: guard }, async (request) => {
      const body = (await readJson(request)) as { yaml?: unknown } | null;
      const source = typeof body?.yaml === 'string' ? body.yaml : null;
      if (!source) throw new BadRequestError('yaml is required');
      if (source.length > MAX_ADMIN_BODY_BYTES) {
        throw new GatewayError(413, 'PAYLOAD_TOO_LARGE', 'Configuration is too large');
      }

      try {
        parseConfigSource(source, process.env, null);
        return { valid: true, errors: [] as string[] };
      } catch (error) {
        if (error instanceof ConfigError) {
          return { valid: false, errors: [...error.errors] };
        }
        return { valid: false, errors: [error instanceof Error ? error.message : 'Unknown validation error'] };
      }
    });

    app.post('/admin/cache/invalidate', { preHandler: guard }, async (request) => {
      const body = (await readJson(request)) as { routeId?: unknown } | null;
      const routeId = typeof body?.routeId === 'string' ? body.routeId : null;
      if (!routeId) throw new BadRequestError('routeId is required');
      if (!app.gatewayConfig.routes.some((route) => route.id === routeId)) {
        throw new BadRequestError(`Unknown route "${routeId}"`);
      }

      const version = await app.cache.bumpVersion(routeId);
      return { routeId, version };
    });

    app.get('/admin/chaos', { preHandler: guard }, async () => {
      if (!app.gatewayConfig.admin.demoMode) {
        return { enabled: false, instances: [] };
      }
      const instances = await Promise.all(
        chaosTargets(app).map(async (target) => ({ ...target, chaos: await readChaosState(target.url) })),
      );
      return { enabled: true, instances };
    });

    app.post('/admin/chaos', { preHandler: guard }, async (request) => {
      if (!app.gatewayConfig.admin.demoMode) {
        throw new ForbiddenError('Chaos controls are disabled outside demo mode');
      }

      const body = (await readJson(request)) as {
        instance?: unknown;
        failRate?: unknown;
        delayMs?: unknown;
        down?: unknown;
      } | null;
      const selector = typeof body?.instance === 'string' ? body.instance : null;
      if (!selector) throw new BadRequestError('instance is required');

      const targets = chaosTargets(app);
      const target = targets.find((candidate) => candidate.url === selector) ??
        targets.find((candidate) => candidate.upstream === selector);
      if (!target) throw new BadRequestError(`Unknown instance "${selector}"`);

      if (body?.failRate !== undefined && (typeof body.failRate !== 'number' || body.failRate < 0 || body.failRate > 1)) {
        throw new BadRequestError('failRate must be a number between 0 and 1');
      }
      if (body?.delayMs !== undefined && (typeof body.delayMs !== 'number' || body.delayMs < 0)) {
        throw new BadRequestError('delayMs must be a non-negative number');
      }
      if (body?.down !== undefined && typeof body.down !== 'boolean') {
        throw new BadRequestError('down must be a boolean');
      }

      const response = await undiciRequest(`${target.url}/chaos`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ failRate: body?.failRate, latencyMs: body?.delayMs, down: body?.down }),
        headersTimeout: 3_000,
        bodyTimeout: 3_000,
      });
      const text = await response.body.text();
      let chaos: unknown = null;
      try {
        chaos = text ? JSON.parse(text) : null;
      } catch {
        chaos = text;
      }

      return { instance: target.url, upstream: target.upstream, statusCode: response.statusCode, chaos };
    });

    app.get('/admin/events', { preHandler: guard }, (request, reply) => {
      reply.hijack();
      reply.raw.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      });
      reply.raw.write('retry: 3000\n: connected\n\n');

      const send = (event: RequestEvent): void => {
        try {
          reply.raw.write(`event: request\ndata: ${JSON.stringify(event)}\n\n`);
        } catch {
          // The client disconnected between checks; cleanup handles it.
        }
      };

      const unsubscribe = app.eventBus.subscribe(send);
      const keepAlive = setInterval(() => {
        try {
          reply.raw.write(': ping\n\n');
        } catch {
          // ignore
        }
      }, 15_000);
      keepAlive.unref?.();

      request.raw.on('close', () => {
        clearInterval(keepAlive);
        unsubscribe();
      });
    });
  },
  { name: 'admin' },
);
