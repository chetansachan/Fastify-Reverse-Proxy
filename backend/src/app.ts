// [fastify-proxy]: draft implementation v1
import Fastify, { LogController, type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import type { Redis } from 'ioredis';
import type { GatewayConfig } from './config/types.js';
import { requestIdGenerator } from './shared/ids.js';
import requestContext from './plugins/request-context.js';
import redisPlugin from './plugins/redis.js';
import securityPlugin from './plugins/security.js';
import metricsPlugin from './plugins/metrics.js';
import eventsPlugin from './plugins/events.js';
import authPlugin from './plugins/auth.js';
import rateLimitPlugin from './plugins/rate-limit.js';
import upstreamsPlugin from './plugins/upstreams.js';
import cachePlugin from './plugins/cache.js';
import errorHandlerPlugin from './plugins/error-handler.js';
import adminPlugin from './admin/index.js';
import { registerRoutes } from './gateway/route-registrar.js';

export interface BuildAppOptions {
  config: GatewayConfig;
  logger?: FastifyServerOptions['logger'];
  redis?: Redis;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const { config } = options;

  const app = Fastify({
    logger: options.logger ?? false,
    genReqId: requestIdGenerator(),
    logController: new LogController({
      disableRequestLogging: true,
      requestIdLogLabel: 'reqId',
    }) as unknown as FastifyServerOptions['logController'],
    trustProxy: config.server.trustProxy,
    bodyLimit: config.server.bodyLimitBytes,
    requestTimeout: config.server.requestTimeoutMs,
    keepAliveTimeout: config.server.keepAliveTimeoutMs,
    connectionTimeout: 10_000,
    forceCloseConnections: 'idle',
    return503OnClosing: true,
    exposeHeadRoutes: false,
    routerOptions: {
      ignoreTrailingSlash: true,
      ignoreDuplicateSlashes: true,
    },
  }).withTypeProvider<TypeBoxTypeProvider>();

  app.server.headersTimeout = config.server.headersTimeoutMs;

  app.decorate('gatewayConfig', config);
  app.decorate('isShuttingDown', false);
  app.decorate('adminToken', config.admin.token);

  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', function (_request, payload, done) {
    done(null, payload);
  });

  await app.register(requestContext);
  await app.register(redisPlugin, { url: config.redis.url, client: options.redis });
  await app.register(securityPlugin, { config });
  await app.register(eventsPlugin);
  await app.register(metricsPlugin);
  await app.register(authPlugin, { config });
  await app.register(rateLimitPlugin, { config });
  await app.register(upstreamsPlugin, { config });
  await app.register(cachePlugin, { config });
  await app.register(errorHandlerPlugin);
  await app.register(adminPlugin, { config });

  await registerRoutes(app, config);

  return app;
}
