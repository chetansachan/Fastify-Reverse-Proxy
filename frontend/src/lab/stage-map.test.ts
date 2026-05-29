import { describe, expect, it } from 'vitest';
import { analyzeResponse } from './stage-map';
import type { LabRequestInput, LabResponse } from './types';

function response(overrides: Partial<LabResponse> = {}): LabResponse {
  const request: LabRequestInput = {
    method: 'GET',
    path: '/users/1',
    headers: {},
    identity: 'customer',
  };
  return {
    id: 'r1',
    at: Date.now(),
    request,
    status: 200,
    statusText: 'OK',
    ok: true,
    durationMs: 5,
    headers: {},
    bodyText: '{}',
    bodyBytes: 2,
    truncated: false,
    json: {},
    requestId: 'req-1',
    trace: null,
    serverTiming: null,
    ...overrides,
  };
}

describe('stage-map', () => {
  it('stops at authorization when the trace says 403', () => {
    const analysis = analyzeResponse(
      response({
        status: 403,
        statusText: 'Forbidden',
        headers: { 'x-gateway-error': 'true' },
        trace: 'context=ok;route=users;auth=ok;authz=403;error=FORBIDDEN',
        json: { code: 'FORBIDDEN', message: 'Insufficient role' },
      }),
    );
    expect(analysis.terminal?.key).toBe('authz');
    expect(analysis.measured).toBe(true);
    expect(analysis.stages.find((stage) => stage.key === 'authz')?.status).toBe('stopped');
    expect(analysis.summary).toContain('Authorization');
  });

  it('distinguishes the two rate limiter tiers with a trace', () => {
    const ip = analyzeResponse(
      response({
        status: 429,
        headers: { 'x-gateway-error': 'true' },
        trace: 'context=ok;rl_ip=429;error=RATE_LIMITED',
        json: { code: 'RATE_LIMITED' },
      }),
    );
    expect(ip.terminal?.key).toBe('ip-limit');

    const user = analyzeResponse(
      response({
        status: 429,
        headers: { 'x-gateway-error': 'true', 'x-ratelimit-limit': '100' },
        trace: 'context=ok;rl_ip=ok;route=users;auth=ok;rl=429;error=RATE_LIMITED',
        json: { code: 'RATE_LIMITED' },
      }),
    );
    expect(user.terminal?.key).toBe('user-limit');
  });

  it('stops at cache on a HIT and skips the proxy', () => {
    const analysis = analyzeResponse(
      response({
        headers: { 'x-cache': 'HIT' },
        trace: 'context=ok;route=users;rl_ip=ok;auth=ok;rl=ok:97;cache=hit',
      }),
    );
    expect(analysis.terminal?.key).toBe('cache');
    expect(analysis.stages.find((stage) => stage.key === 'proxy')?.status).toBe('skipped');
    expect(analysis.summary).toContain('Served from cache');
  });

  it('maps authentication failures without a trace as inferred', () => {
    const analysis = analyzeResponse(
      response({
        status: 401,
        statusText: 'Unauthorized',
        headers: { 'x-gateway-error': 'true' },
        json: { code: 'INVALID_TOKEN', message: 'Invalid token' },
      }),
    );
    expect(analysis.terminal?.key).toBe('auth');
    expect(analysis.measured).toBe(false);
    expect(analysis.stages.some((stage) => stage.origin === 'inferred')).toBe(true);
    expect(analysis.summary).toContain('inferred');
  });

  it('maps body limits and unknown routes', () => {
    expect(
      analyzeResponse(
        response({
          status: 413,
          headers: { 'x-gateway-error': 'true' },
          json: { code: 'PAYLOAD_TOO_LARGE' },
        }),
      ).terminal?.key,
    ).toBe('body');

    expect(
      analyzeResponse(
        response({
          status: 404,
          headers: { 'x-gateway-error': 'true' },
          json: { code: 'ROUTE_NOT_FOUND' },
        }),
      ).terminal?.key,
    ).toBe('route');
  });

  it('maps upstream failures to the proxy stage', () => {
    const analysis = analyzeResponse(
      response({
        status: 504,
        statusText: 'Gateway Timeout',
        headers: { 'x-gateway-error': 'true' },
        trace: 'context=ok;route=users;auth=ok;instance=http://users-1;proxy=504;error=UPSTREAM_TIMEOUT',
        json: { code: 'UPSTREAM_TIMEOUT' },
      }),
    );
    expect(analysis.terminal?.key).toBe('proxy');
    expect(analysis.stages.find((stage) => stage.key === 'proxy')?.origin).toBe('measured');
  });

  it('treats an upstream 500 as a completed pass through the proxy', () => {
    const analysis = analyzeResponse(
      response({
        status: 500,
        statusText: 'Internal Server Error',
        json: { message: 'upstream failed' },
      }),
    );
    expect(analysis.terminal).toBeNull();
    expect(analysis.stages.every((stage) => stage.status === 'passed')).toBe(true);
    expect(analysis.summary).toContain('Completed at Proxy');
  });

  it('reports a network failure without guessing a stage', () => {
    const analysis = analyzeResponse(
      response({
        status: 0,
        statusText: 'Network error',
        networkError: 'Failed to fetch',
      }),
    );
    expect(analysis.terminal).toBeNull();
    expect(analysis.networkError).toBe(true);
    expect(analysis.stages.every((stage) => stage.status === 'unknown')).toBe(true);
    expect(analysis.summary).toContain('No response from the gateway');
  });
});
