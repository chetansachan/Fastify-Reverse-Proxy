import { describe, expect, it } from 'vitest';
import { explainResponse, prettyInstance } from './explain';
import type { LabRequestInput, LabResponse } from './types';

function response(overrides: Partial<LabResponse> = {}): LabResponse {
  const request: LabRequestInput = { method: 'GET', path: '/users/1', headers: {}, identity: 'customer' };
  return {
    id: 'r1',
    at: Date.now(),
    request,
    status: 200,
    statusText: 'OK',
    ok: true,
    durationMs: 12,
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

describe('explain', () => {
  it('always folds the fourteen stages into six readable steps', () => {
    const result = explainResponse(response());
    expect(result.steps).toHaveLength(6);
    expect(result.steps.map((step) => step.key)).toEqual([
      'received',
      'route',
      'identity',
      'limits',
      'cache',
      'forward',
    ]);
  });

  it('turns a measured success into a sentence that names the instance', () => {
    const result = explainResponse(
      response({ trace: 'context=ok;route=users;auth=ok;rl=ok:99;cache=miss;instance=http://127.0.0.1:3001' }),
    );

    expect(result.tone).toBe('ok');
    expect(result.headline).toBe('It worked (200)');
    expect(result.explanation).toContain('127.0.0.1:3001');
    expect(result.stoppedAt).toBeNull();
    expect(result.measured).toBe(true);
    expect(result.steps.every((step) => step.status === 'ok')).toBe(true);
    expect(result.steps.find((step) => step.key === 'limits')?.detail).toContain('99 requests left');
  });

  it('names the step that blocked the request and explains the login one in plain words', () => {
    const result = explainResponse(
      response({
        status: 401,
        statusText: 'Unauthorized',
        ok: false,
        headers: { 'x-gateway-error': 'true' },
        trace: 'context=ok;route=users;auth=missing;error=INVALID_TOKEN',
        json: { code: 'INVALID_TOKEN', message: 'Missing bearer token' },
      }),
    );

    expect(result.tone).toBe('bad');
    expect(result.headline).toBe('Blocked: not signed in');
    expect(result.stoppedAt).toBe('Checked who you are');
    expect(result.explanation).toContain('Missing bearer token');
    expect(result.steps.find((step) => step.key === 'identity')?.status).toBe('blocked');
    expect(result.steps.find((step) => step.key === 'forward')?.status).toBe('skipped');
  });

  it('explains a cache hit without pretending a service answered', () => {
    const result = explainResponse(
      response({ headers: { 'x-cache': 'HIT', age: '4' }, trace: 'context=ok;route=users;auth=ok;cache=hit' }),
    );

    expect(result.headline).toContain('served from cache');
    expect(result.steps.find((step) => step.key === 'cache')?.detail).toContain('saved copy');
    expect(result.steps.find((step) => step.key === 'forward')?.status).toBe('skipped');
  });

  it('says the gateway never answered instead of guessing a stage', () => {
    const result = explainResponse(
      response({ status: 0, statusText: 'Network error', ok: false, networkError: 'Failed to fetch' }),
    );

    expect(result.tone).toBe('bad');
    expect(result.headline).toBe('The gateway did not answer');
    expect(result.stoppedAt).toBeNull();
    expect(result.steps.every((step) => step.status === 'unknown')).toBe(true);
  });

  it('has a plain-language headline for the usual failures', () => {
    expect(explainResponse(response({ status: 403 })).headline).toBe('Blocked: your role is not allowed');
    expect(explainResponse(response({ status: 404 })).headline).toBe('No route for this address');
    expect(explainResponse(response({ status: 429 })).headline).toBe('Blocked: too many requests');
    expect(explainResponse(response({ status: 503 })).headline).toBe('No healthy service to send this to');
    expect(explainResponse(response({ status: 500 })).headline).toBe('The service failed (500)');
  });

  it('strips the scheme from instance urls', () => {
    expect(prettyInstance('http://127.0.0.1:3001/')).toBe('127.0.0.1:3001');
    expect(prettyInstance('https://users-1:3001')).toBe('users-1:3001');
  });
});
