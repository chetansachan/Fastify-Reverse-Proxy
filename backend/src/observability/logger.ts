// [fastify-proxy]: draft implementation v1
import type { FastifyRequest, FastifyServerOptions } from 'fastify';

const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-internal-auth"]',
  'res.headers["set-cookie"]',
];

const SENSITIVE_QUERY = /([?&](?:token|access_token|id_token|api_key|apikey|secret|password)=)[^&#]*/gi;

export function scrubUrl(url: string): string {
  return url.replace(SENSITIVE_QUERY, '$1[REDACTED]');
}

export function buildLoggerOptions(level: string): FastifyServerOptions['logger'] {
  return {
    level,
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    serializers: {
      req(request: FastifyRequest) {
        return {
          method: request.method,
          url: scrubUrl(request.url),
          host: request.headers.host,
        };
      },
      res(reply: { statusCode?: number }) {
        return { statusCode: reply.statusCode };
      },
    },
  };
}
