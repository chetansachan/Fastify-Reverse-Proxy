import fp from 'fastify-plugin';
import { Metrics } from '../observability/metrics.js';
import { hashUserId } from '../observability/event-bus.js';

export default fp(
  async (app) => {
    const metrics = new Metrics();
    app.decorate('metrics', metrics);

    app.addHook('onResponse', async (request, reply) => {
      const context = request.gw;
      if (!context) return;

      const durationMs = Date.now() - context.startedAt;
      const route = context.routeId ?? 'unmatched';
      const upstream = context.upstream ?? 'none';

      app.metrics.observeRequest(route, upstream, reply.statusCode, context.cacheStatus, durationMs);
      if (context.cacheStatus) {
        app.metrics.recordCache(route, context.cacheStatus);
      }
      app.metrics.syncUpstreams(app.upstreams);

      app.eventBus.publish({
        ts: Date.now(),
        reqId: request.id,
        method: request.method,
        route,
        path: request.url,
        status: reply.statusCode,
        durationMs: Math.round(durationMs * 10) / 10,
        upstream: context.upstream,
        instance: context.instanceUrl,
        cache: context.cacheStatus,
        userIdHash: hashUserId(context.userId),
        retries: context.retries,
        gatewayError: context.gatewayError,
      });

      request.log.info(
        {
          method: request.method,
          route,
          path: request.url,
          status: reply.statusCode,
          durationMs: Math.round(durationMs * 10) / 10,
          upstream: context.upstream,
          instance: context.instanceUrl,
          upstreamMs: context.upstreamMs,
          cache: context.cacheStatus,
          userId: context.userId,
          retries: context.retries,
          rateLimitTier: context.rateLimitTier,
        },
        'request completed',
      );
    });

    app.addHook('onClose', async () => {
      app.metrics.registry.clear();
    });
  },
  { name: 'metrics' },
);
