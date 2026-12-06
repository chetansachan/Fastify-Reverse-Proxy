import { describe, expect, it } from 'vitest';
import {
  barWidth,
  buildTimings,
  buildTraceView,
  cacheStatusOf,
  forgedHeaders,
  parseUpstreamMs,
  pickComparison,
} from './hops';
import type { LabRequestInput, LabResponse } from './types';

function response(overrides: Partial<LabResponse> = {}): LabResponse {
  const request: LabRequestInput = { method: 'GET', path: '/users/1', headers: {}, identity: 'customer' };
  return {
    id: `r${Math.random()}`,
    at: Date.now(),
    request,
    status: 200,
    statusText: 'OK',
    ok: true,
    durationMs: 41,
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

const MEASURED = 'context=ok;route=users;auth=ok;rl=ok:99;cache=miss;instance=http://127.0.0.1:3001;upstream=200';

describe('hops', () => {
  it('always answers with the five hops in the order a request travels', () => {
    const view = buildTraceView(response({ trace: MEASURED }));
    expect(view.hops.map((hop) => hop.key)).toEqual(['client', 'proxy', 'cache', 'upstream', 'response']);
    expect(view.hops.map((hop) => hop.index)).toEqual([1, 2, 3, 4, 5]);
  });

  it('puts the cache and the response in focus when the cache answered', () => {
    const view = buildTraceView(
      response({
        durationMs: 4,
        headers: { 'x-cache': 'HIT' },
        trace: 'context=ok;route=users;auth=ok;rl=ok:99;cache=hit',
        serverTiming: null,
      }),
    );

    const states = Object.fromEntries(view.hops.map((hop) => [hop.key, hop.state]));
    expect(states.cache).toBe('active');
    expect(states.upstream).toBe('skipped');
    expect(states.response).toBe('active');
    expect(view.hops.find((hop) => hop.key === 'cache')?.badge).toEqual({ label: 'HIT', tone: 'brand' });
  });

  it('stops at the proxy when the token is missing', () => {
    const view = buildTraceView(
      response({
        status: 401,
        statusText: 'Unauthorized',
        ok: false,
        headers: { 'x-gateway-error': 'true' },
        trace: 'context=ok;route=users;auth=missing;error=INVALID_TOKEN',
        json: { code: 'INVALID_TOKEN', message: 'Missing bearer token' },
      }),
    );

    const states = Object.fromEntries(view.hops.map((hop) => [hop.key, hop.state]));
    expect(states.client).toBe('passed');
    expect(states.proxy).toBe('blocked');
    expect(states.cache).toBe('skipped');
    expect(states.upstream).toBe('skipped');
    expect(view.hops[4]?.badge).toEqual({ label: '401', tone: 'warn' });
  });

  it('shows the headers the client tried to forge, then the real one', () => {
    const forged = response({
      request: {
        method: 'GET',
        path: '/whoami',
        identity: 'customer',
        headers: { 'x-user-id': 'u_someone_else', 'x-gateway-lab': 'true' },
      },
      json: { userId: 'u_lab_customer_abc' },
    });

    const lines = forgedHeaders(forged);
    expect(lines).toEqual([{ text: 'x-user-id: u_someone_else', tone: 'bad' }]);

    const proxy = buildTraceView(forged).hops.find((hop) => hop.key === 'proxy');
    expect(proxy?.lines).toEqual([
      { text: 'x-user-id: u_someone_else', tone: 'bad' },
      { text: 'x-user-id: u_lab_customer_abc', tone: 'ok' },
    ]);
  });

  it('reads the upstream time out of server-timing', () => {
    expect(parseUpstreamMs('upstream;dur=38')).toBe(38);
    expect(parseUpstreamMs('upstream;dur=0.5')).toBe(0.5);
    expect(parseUpstreamMs(null)).toBeNull();
    expect(parseUpstreamMs('cache;dur=1')).toBeNull();
  });

  it('timestamps the five steps, with the upstream row measured', () => {
    const timings = buildTimings(
      response({ durationMs: 41, serverTiming: 'upstream;dur=38', trace: MEASURED }),
    );

    expect(timings.map((timing) => timing.key)).toEqual(['received', 'stripped', 'cache', 'upstream', 'sent']);
    expect(timings[0]?.ms).toBe(0);
    expect(timings[3]?.ms).toBe(39);
    expect(timings[3]?.measured).toBe(true);
    expect(timings[4]?.ms).toBe(41);
  });

  it('marks the upstream row as not reached when the cache answered', () => {
    const timings = buildTimings(response({ durationMs: 4, serverTiming: null, headers: { 'x-cache': 'HIT' } }));
    expect(timings[3]?.ms).toBeNull();
    expect(timings[4]?.ms).toBe(4);
  });

  it('pairs the latest call with the one before it when something changed', () => {
    const first = response({ durationMs: 41, headers: { 'x-cache': 'MISS' }, trace: MEASURED });
    const repeat = response({ durationMs: 4, headers: { 'x-cache': 'HIT' } });

    expect(pickComparison([first, repeat])).toEqual({ first, repeat });
    expect(pickComparison([first, first])).toBeNull();
    expect(pickComparison([])).toBeNull();
  });

  it('keeps showing the last pair while other requests are sent', () => {
    const first = response({ durationMs: 41, headers: { 'x-cache': 'MISS' }, trace: MEASURED });
    const repeat = response({ durationMs: 4, headers: { 'x-cache': 'HIT' } });
    const unrelated = response({
      durationMs: 9,
      status: 401,
      request: { method: 'GET', path: '/users/2', headers: {}, identity: 'none' },
    });

    expect(pickComparison([first, repeat, unrelated])).toEqual({ first, repeat });
  });

  it('never renders a comparison bar as zero width', () => {
    expect(barWidth(0, 41)).toBe(4);
    expect(barWidth(41, 41)).toBe(100);
    expect(barWidth(41, 0)).toBe(0);
  });

  it('reads the cache header case-insensitively', () => {
    expect(cacheStatusOf(response({ headers: { 'x-cache': 'HIT' } }))).toBe('HIT');
    expect(cacheStatusOf(response())).toBeNull();
  });
});
