// [fastify-proxy]: draft implementation v1
import type { FastifyInstance, HTTPMethods } from 'fastify';
import replyFrom from '@fastify/reply-from';
import type { GatewayConfig, RouteConfig } from '../config/types.js';
import { authPolicy } from './policies/auth.policy.js';
import { bodyLimitPolicy } from './policies/body-limit.policy.js';
import { cacheLookupPolicy } from './policies/cache.policy.js';
import { routeRateLimitPolicy } from './policies/rate-limit.policy.js';
import { createProxyHandler } from './proxy.js';

export async function registerRoutes(app: FastifyInstance, config: GatewayConfig): Promise<void> {
  const byUpstream = new Map<string, RouteConfig[]>();
  for (const route of config.routes) {
    const list = byUpstream.get(route.upstream) ?? [];
    list.push(route);
    byUpstream.set(route.upstream, list);
  }

  for (const [upstreamName, routes] of byUpstream) {
    const upstream = config.upstreams.get(upstreamName as never);
    if (!upstream) continue;

    await app.register(async (upstreamScope) => {
      await upstreamScope.register(replyFrom, {
        maxRetriesOn503: 0,
        disableRequestLogging: true,
        undici: {
          connections: 64,
          pipelining: 1,
          keepAliveTimeout: 4_000,
          connectTimeout: upstream.timeouts.connectMs,
          headersTimeout: upstream.timeouts.headersMs,
          bodyTimeout: upstream.timeouts.bodyMs,
        },
      });

      for (const route of routes) {
        await upstreamScope.register(async (routeScope) => {
          routeScope.addHook('onRequest', async (request) => {
            if (request.gw) {
              request.gw.routeId = route.id;
              request.gw.upstream = route.upstream;
              request.gw.trace.push(`route=${route.id}`);
            }
          });

          routeScope.addHook('onRequest', authPolicy(route, app));

          const limiter = routeRateLimitPolicy(route, app);
          if (limiter) routeScope.addHook('onRequest', limiter);

          if (route.cache) {
            routeScope.addHook('onRequest', cacheLookupPolicy(route, app));
          }

          routeScope.addHook('preParsing', bodyLimitPolicy(route, app));

          const handler = createProxyHandler(route, app);
          const options = {
            handler,
            config: { gateway: { routeId: route.id } },
          };

          routeScope.route({
            method: [...route.methods] as HTTPMethods[],
            url: route.prefix,
            ...options,
          });
          routeScope.route({
            method: [...route.methods] as HTTPMethods[],
            url: `${route.prefix}/*`,
            ...options,
          });
        });
      }
    });
  }
}
