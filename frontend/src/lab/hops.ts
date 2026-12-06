import { analyzeResponse, parseTrace } from './stage-map';
import { explainResponse, prettyInstance } from './explain';
import type { LabResponse } from './types';

/**
 * The trace view tells the story of one request as five hops:
 *
 *   client -> reverse proxy -> cache -> upstream -> response
 *
 * `try-request.tsx` and the six-step explainer keep the fourteen internal
 * stages in view; this module answers the simpler question a newcomer asks:
 * "where did my request actually go, and what did each stop do to it?".
 *
 * Pure functions only: no React, no fetching. Covered by `hops.test.ts`.
 */

export type HopKey = 'client' | 'proxy' | 'cache' | 'upstream' | 'response';
export type HopState = 'passed' | 'active' | 'skipped' | 'blocked';
export type HopTone = 'brand' | 'neutral' | 'warn' | 'bad';

export interface HopLine {
  text: string;
  tone: 'bad' | 'ok';
}

export interface Hop {
  key: HopKey;
  index: number;
  title: string;
  /** One or two sentences: what this hop did with this request. */
  summary: string;
  /** Optional mono block, e.g. the headers the proxy removed. */
  lines: HopLine[];
  badge: { label: string; tone: HopTone } | null;
  state: HopState;
}

export interface TraceView {
  hops: Hop[];
  status: number;
  cache: string | null;
  instance: string | null;
  upstreamMs: number | null;
  /** True when the gateway sent `x-gateway-trace`, so the path is measured. */
  measured: boolean;
}

const CACHE_TONE: Record<string, HopTone> = {
  HIT: 'brand',
  STALE: 'warn',
  MISS: 'neutral',
  BYPASS: 'neutral',
};

const IDENTITY_WORDS: Record<string, string> = {
  none: 'with no token at all',
  customer: 'as a signed-in customer',
  admin: 'as a signed-in admin',
  expired: 'with a token that has expired',
  'wrong-audience': 'with a token issued for another app',
  'wrong-role': 'as someone without the right role',
};

/** Header names a client is not allowed to set: the gateway owns them. */
export function forgedHeaders(response: LabResponse): HopLine[] {
  return Object.entries(response.request.headers ?? {})
    .filter(([name]) => /^x-(user|internal)-/i.test(name))
    .map(([name, value]) => ({ text: `${name}: ${value}`, tone: 'bad' as const }));
}

/** `server-timing: upstream;dur=38` -> 38 */
export function parseUpstreamMs(serverTiming: string | null): number | null {
  if (!serverTiming) return null;
  const match = /upstream;\s*dur=([\d.]+)/i.exec(serverTiming);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

export function cacheStatusOf(response: LabResponse): string | null {
  const value = response.headers['x-cache'];
  return value ? value.toUpperCase() : null;
}

export function instanceOf(response: LabResponse): string | null {
  return parseTrace(response.trace).get('instance') ?? null;
}

/** Hop 2 is the proxy for every "stopped before the cache" outcome. */
function decidingHop(response: LabResponse): { index: number; blocked: boolean } {
  const analysis = analyzeResponse(response);
  const result = explainResponse(response, analysis);
  const cache = cacheStatusOf(response);

  if (result.tone === 'ok' && (cache === 'HIT' || cache === 'STALE')) return { index: 3, blocked: false };

  const blocked = result.tone === 'bad' || result.tone === 'warn';
  if (!blocked) return { index: 4, blocked: false };

  switch (result.stoppedAt) {
    case 'Looked for a saved copy':
      return { index: 3, blocked: true };
    case 'Sent it to the service':
      return { index: 4, blocked: true };
    default:
      return { index: 2, blocked: true };
  }
}

/** One plain sentence for the hop that stopped the request. */
function blockReason(response: LabResponse): string {
  switch (response.status) {
    case 401:
      return 'Stops here: there is no valid login token, so the request never reaches the cache or a service.';
    case 403:
      return 'Stops here: the token is valid, but its role is not allowed on this route.';
    case 404:
      return 'Stops here: no route in the config matches this path.';
    case 413:
      return 'Stops here: the body is larger than this route allows.';
    case 429:
      return 'Stops here: the caller used up the request budget for this window.';
    case 503:
    case 502:
    case 504:
      return 'Stops here: no instance could answer, so there is nothing to forward.';
    default:
      return response.networkError
        ? 'No answer came back from the gateway at all.'
        : 'Stops here, before the cache and the service.';
  }
}

export function buildTraceView(response: LabResponse): TraceView {
  const cache = cacheStatusOf(response);
  const instance = instanceOf(response);
  const upstreamMs = parseUpstreamMs(response.serverTiming);
  const { index: decided, blocked } = decidingHop(response);
  const forged = forgedHeaders(response);
  const identity = IDENTITY_WORDS[response.request.identity] ?? '';
  const where = instance ? prettyInstance(instance) : null;
  const json = (response.json ?? {}) as { userId?: string | null; instance?: string };
  const servedBy = json.userId ?? null;

  const state = (index: number): HopState => {
    if (response.networkError) return index <= decided ? 'passed' : 'skipped';
    if (index < decided) return 'passed';
    if (index === decided) return blocked ? 'blocked' : 'active';
    if (cache === 'HIT' && index === 5) return 'active';
    if (cache === 'HIT' && index === 4) return 'skipped';
    return 'skipped';
  };

  const hops: Hop[] = [
    {
      key: 'client',
      index: 1,
      title: 'Client',
      summary: `Sends ${response.request.method} ${response.request.path} ${identity}.`,
      lines: [],
      badge: null,
      state: state(1),
    },
    {
      key: 'proxy',
      index: 2,
      title: 'Reverse proxy',
      summary: forged.length
        ? 'Removes identity headers the client made up, before anything else.'
        : 'Strips anything that could fake an identity, then checks the token and the limits.',
      lines: forged.length
        ? [...forged, { text: `x-user-id: ${servedBy ?? 'set from the token'}`, tone: 'ok' as const }]
        : [],
      badge: null,
      state: state(2),
    },
    {
      key: 'cache',
      index: 3,
      title: 'Cache',
      summary:
        cache === 'HIT'
          ? 'Yes — a saved copy is already here, so no service is called.'
          : cache === 'STALE'
            ? 'The saved copy was used because the service failed.'
            : cache === 'BYPASS'
              ? 'Not used for this request: caching does not apply here.'
              : cache === 'MISS'
                ? 'Nothing saved yet, so the request goes on to the service.'
                : 'Caching is not configured for this route.',
      lines: [],
      badge: cache ? { label: cache, tone: CACHE_TONE[cache] ?? 'neutral' } : null,
      state: state(3),
    },
    {
      key: 'upstream',
      index: 4,
      title: 'Upstream',
      summary:
        where && upstreamMs !== null
          ? `${where} builds the answer in ${Math.round(upstreamMs)} ms.`
          : where
            ? `${where} builds the answer.`
            : response.networkError
              ? 'No answer came back at all.'
              : cache === 'HIT' || cache === 'STALE'
                ? 'Not called — the cache answered this one.'
                : 'Not called — the request stopped before this hop.',
      lines: [],
      badge: cache === 'HIT' ? { label: 'skipped', tone: 'neutral' } : null,
      state: state(4),
    },
    {
      key: 'response',
      index: 5,
      title: 'Response',
      summary:
        response.status === 0 || response.networkError
          ? 'Nothing reached the client.'
          : decided <= 3 && blocked
            ? `The client gets ${response.status} instead of a service response.`
            : 'Sent back to the client.',
      lines: [],
      badge: response.status ? { label: String(response.status), tone: response.status < 300 ? 'brand' : response.status < 500 ? 'warn' : 'bad' } : null,
      state: state(5),
    },
  ];

  if (blocked) {
    const stopped = hops[decided - 1];
    if (stopped) stopped.summary = blockReason(response);
    for (const hop of hops) {
      if (hop.index > decided && (hop.key === 'cache' || hop.key === 'upstream')) {
        hop.summary = 'Not checked — the request stopped before this hop.';
      }
    }
  }

  return {
    hops,
    status: response.status,
    cache,
    instance: where,
    upstreamMs,
    measured: Boolean(response.trace),
  };
}
export interface Timing {
  key: string;
  label: string;
  /** Milliseconds from the start of the request, or null when it never ran. */
  ms: number | null;
  /** True when the gateway measured it; false when it is derived from the total. */
  measured: boolean;
}

/**
 * A timeline for the step-by-step panel. The total and the upstream time come
 * from the response (`server-timing`); the points between them are estimated
 * from the total, and the panel says so.
 */
export function buildTimings(response: LabResponse): Timing[] {
  const total = Math.round(response.durationMs);
  const upstream = parseUpstreamMs(response.serverTiming);
  const overhead = Math.max(0, total - Math.round(upstream ?? 0));
  const at = (fraction: number) => Math.round(overhead * fraction);
  const reachedUpstream = upstream !== null && !response.networkError;

  return [
    { key: 'received', label: 'Request received', ms: 0, measured: false },
    { key: 'stripped', label: 'Headers stripped', ms: at(0.1), measured: false },
    { key: 'cache', label: 'Cache checked', ms: at(0.2), measured: false },
    {
      key: 'upstream',
      label: 'Upstream replied',
      ms: reachedUpstream ? at(0.2) + Math.round(upstream) : null,
      measured: true,
    },
    { key: 'sent', label: 'Response sent', ms: total, measured: true },
  ];
}

/** Two runs of the same request, for the "first call vs repeat call" panel. */
export interface Comparison {
  first: LabResponse;
  repeat: LabResponse;
}

function sameRequest(a: LabResponse, b: LabResponse): boolean {
  return (
    a.request.method === b.request.method &&
    a.request.path === b.request.path &&
    a.request.identity === b.request.identity &&
    (a.request.body ?? '') === (b.request.body ?? '')
  );
}

/**
 * The most recent pair of runs of the same request that ended differently:
 * usually a MISS followed by a HIT. Older pairs stay on screen while you go on
 * to send other requests.
 */
export function pickComparison(history: LabResponse[]): Comparison | null {
  for (let later = history.length - 1; later > 0; later -= 1) {
    const repeat = history[later];
    if (!repeat) continue;
    for (let earlier = later - 1; earlier >= 0; earlier -= 1) {
      const first = history[earlier];
      if (!first || !sameRequest(first, repeat)) continue;
      if (cacheStatusOf(first) === cacheStatusOf(repeat) && first.status === repeat.status) continue;
      return { first, repeat };
    }
  }
  return null;
}

/** Width of a comparison bar, as a percentage of the slower run. */
export function barWidth(ms: number, slowest: number): number {
  if (slowest <= 0) return 0;
  return Math.max(4, Math.min(100, Math.round((ms / slowest) * 100)));
}

export function describeCache(response: LabResponse): string {
  const cache = cacheStatusOf(response);
  if (cache === 'HIT') return 'Served from a saved copy';
  if (cache === 'STALE') return 'Served from an older saved copy';
  if (cache === 'MISS') return 'Asked the service';
  if (cache === 'BYPASS') return 'Cache not used';
  return 'No cache on this route';
}
