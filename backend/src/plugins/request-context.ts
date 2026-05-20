// [fastify-proxy]: draft implementation v1
import fp from 'fastify-plugin';
import { createRequestContext } from '../gateway/context.js';
import { stripSpoofableHeaders } from '../gateway/headers.js';

export default fp(
  async (app) => {
    app.decorateRequest('gw', null);

    app.addHook('onRequest', async (request, reply) => {
      const forwardedFor = [...(request.ips ?? []), request.socket.remoteAddress ?? '']
        .filter(Boolean)
        .join(', ');
      const context = createRequestContext(request.ip, forwardedFor);
      context.lab = request.headers['x-gateway-lab'] === 'true';
      context.trace.push('context=ok');
      request.gw = context;

      stripSpoofableHeaders(request.headers as Record<string, unknown>);
      request.headers['x-request-id'] = request.id;
      reply.header('x-request-id', request.id);
    });

    app.addHook('onSend', (request, reply, payload, done) => {
      const context = request.gw;
      reply.header('x-request-id', request.id);

      if (context?.upstreamMs !== null && context?.upstreamMs !== undefined) {
        reply.header('server-timing', `upstream;dur=${context.upstreamMs}`);
      }
      if (context?.lab && app.gatewayConfig.admin.demoMode) {
        reply.header('x-gateway-trace', context.trace.join(';'));
      }

      done(null, payload);
    });
  },
  { name: 'request-context' },
);
