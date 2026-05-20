// [fastify-proxy]: draft implementation v1
import fp from 'fastify-plugin';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import {
  GatewayError,
  PayloadTooLargeError,
  RouteNotFoundError,
  OverloadedError,
  type ErrorBody,
  type GatewayErrorCode,
} from '../shared/errors.js';

export function sendGatewayError(request: FastifyRequest, reply: FastifyReply, error: GatewayError): void {
  if (request.gw) {
    request.gw.gatewayError = true;
    request.gw.trace.push(`error=${error.code}`);
  }

  const body: ErrorBody = {
    statusCode: error.statusCode,
    code: error.code,
    message: error.message,
    requestId: request.id,
  };

  reply.code(error.statusCode).type('application/json');
  for (const [name, value] of Object.entries(error.headers)) {
    reply.header(name, value);
  }
  if (error.retryAfterSec !== undefined) {
    reply.header('retry-after', String(error.retryAfterSec));
  }
  reply.header('x-gateway-error', 'true');
  reply.send(body);
}

function classify(error: FastifyError): GatewayError {
  if (error instanceof GatewayError) return error;

  if ((error as { validation?: unknown }).validation) {
    return new GatewayError(400, 'BAD_REQUEST', 'Request validation failed');
  }

  if (error.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
    return new PayloadTooLargeError(Number((error as { limit?: number }).limit ?? 0));
  }

  if (error.code === 'FST_UNDER_PRESSURE') {
    return new OverloadedError(1);
  }

  if (error.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') {
    return new GatewayError(400, 'BAD_REQUEST', 'Unsupported content type');
  }

  if (typeof error.statusCode === 'number' && error.statusCode >= 400 && error.statusCode < 500) {
    const code: GatewayErrorCode = 'BAD_REQUEST';
    return new GatewayError(error.statusCode, code, 'Malformed request');
  }

  return new GatewayError(500, 'INTERNAL_ERROR', 'Internal server error');
}

export default fp(
  async (app) => {
    app.setErrorHandler((error, request, reply) => {
      request.log.debug({ err: error }, 'request error');
      if ((error as FastifyError).code === 'FST_UNDER_PRESSURE') {
        app.metrics.recordLoadShed('pressure');
      }
      const gatewayError = classify(error as FastifyError);

      if (gatewayError.statusCode >= 500 && !(error instanceof GatewayError)) {
        request.log.error({ err: error }, 'unhandled request error');
      }

      sendGatewayError(request, reply, gatewayError);
    });

    app.setNotFoundHandler((request, reply) => {
      sendGatewayError(request, reply, new RouteNotFoundError());
    });
  },
  { name: 'error-handler' },
);
