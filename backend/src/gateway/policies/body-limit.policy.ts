// [fastify-proxy]: draft implementation v1
import { Transform, type Readable } from 'node:stream';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { RouteConfig } from '../../config/types.js';
import { PayloadTooLargeError } from '../../shared/errors.js';

export function bodyLimitPolicy(route: RouteConfig, app: FastifyInstance) {
  const limit = route.bodyLimitBytes ?? app.gatewayConfig.server.bodyLimitBytes;

  return async (request: FastifyRequest, _reply: FastifyReply, payload: Readable): Promise<Readable> => {
    const declared = Number(request.headers['content-length']);
    if (Number.isFinite(declared) && declared > limit) {
      request.gw?.trace.push('body=413');
      throw new PayloadTooLargeError(limit);
    }

    let received = 0;
    const counter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        received += chunk.length;
        if (received > limit) {
          request.gw?.trace.push('body=413');
          callback(new PayloadTooLargeError(limit));
          return;
        }
        callback(null, chunk);
      },
    });

    return payload.pipe(counter);
  };
}
