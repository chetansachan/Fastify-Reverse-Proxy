export type GatewayErrorCode =
  | 'BAD_REQUEST'
  | 'INVALID_TOKEN'
  | 'TOKEN_EXPIRED'
  | 'FORBIDDEN'
  | 'ROUTE_NOT_FOUND'
  | 'PAYLOAD_TOO_LARGE'
  | 'RATE_LIMITED'
  | 'UPSTREAM_ERROR'
  | 'UPSTREAM_UNAVAILABLE'
  | 'UPSTREAM_TIMEOUT'
  | 'OVERLOADED'
  | 'AUTH_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface GatewayErrorOptions {
  retryAfterSec?: number;
  headers?: Record<string, string>;
}

export class GatewayError extends Error {
  readonly statusCode: number;
  readonly code: GatewayErrorCode;
  readonly retryAfterSec: number | undefined;
  readonly headers: Record<string, string>;

  constructor(
    statusCode: number,
    code: GatewayErrorCode,
    message: string,
    options: GatewayErrorOptions = {},
  ) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.retryAfterSec = options.retryAfterSec;
    this.headers = options.headers ?? {};
  }
}

export class BadRequestError extends GatewayError {
  constructor(message = 'Malformed request') {
    super(400, 'BAD_REQUEST', message);
  }
}

export class UnauthorizedError extends GatewayError {
  constructor(code: 'INVALID_TOKEN' | 'TOKEN_EXPIRED' | 'AUTH_UNAVAILABLE' = 'INVALID_TOKEN', message?: string) {
    super(
      code === 'AUTH_UNAVAILABLE' ? 503 : 401,
      code,
      message ?? (code === 'TOKEN_EXPIRED' ? 'Token expired' : 'Invalid token'),
      { headers: { 'www-authenticate': 'Bearer realm="gateway"' } },
    );
  }
}

export class ForbiddenError extends GatewayError {
  constructor(message = 'Forbidden') {
    super(403, 'FORBIDDEN', message);
  }
}

export class RouteNotFoundError extends GatewayError {
  constructor(message = 'No matching route') {
    super(404, 'ROUTE_NOT_FOUND', message);
  }
}

export class PayloadTooLargeError extends GatewayError {
  constructor(limit: number) {
    super(413, 'PAYLOAD_TOO_LARGE', `Request body exceeds the ${limit} byte limit`);
  }
}

export class RateLimitedError extends GatewayError {
  constructor(retryAfterSec: number, message = 'Rate limit exceeded') {
    super(429, 'RATE_LIMITED', message, { retryAfterSec });
  }
}

export class UpstreamError extends GatewayError {
  constructor(message = 'Upstream request failed') {
    super(502, 'UPSTREAM_ERROR', message);
  }
}

export class UpstreamTimeoutError extends GatewayError {
  constructor(message = 'Upstream request timed out') {
    super(504, 'UPSTREAM_TIMEOUT', message);
  }
}

export class UpstreamUnavailableError extends GatewayError {
  constructor(message = 'No upstream instance available', retryAfterSec = 5) {
    super(503, 'UPSTREAM_UNAVAILABLE', message, { retryAfterSec });
  }
}

export class OverloadedError extends GatewayError {
  constructor(retryAfterSec = 1) {
    super(503, 'OVERLOADED', 'Gateway is shedding load', { retryAfterSec });
  }
}

export interface ErrorBody {
  statusCode: number;
  code: GatewayErrorCode;
  message: string;
  requestId: string;
}

export function isGatewayError(error: unknown): error is GatewayError {
  return error instanceof GatewayError;
}
