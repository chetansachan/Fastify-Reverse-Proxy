// [fastify-proxy]: draft implementation v1
import { randomUUID } from 'node:crypto';

export const SAFE_REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;

export function isValidRequestId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_REQUEST_ID.test(value);
}

export function requestIdGenerator() {
  return (req: { headers: Record<string, string | string[] | undefined> }): string => {
    const header = req.headers['x-request-id'];
    const inbound = Array.isArray(header) ? header[0] : header;
    return isValidRequestId(inbound) ? inbound : randomUUID();
  };
}
