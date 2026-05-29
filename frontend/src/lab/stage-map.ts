import type { LabAnalysis, LabAnalysisStage, LabResponse } from './types';

const STAGE_DEFINITIONS = [
  { key: 'context', name: 'Request context', description: 'Request id, spoofable header stripping' },
  { key: 'shed', name: 'Load shedding', description: 'Event loop, heap or RSS pressure' },
  { key: 'cors', name: 'CORS', description: 'Preflight answered before auth' },
  { key: 'ip-limit', name: 'IP rate limit', description: 'Loose pre-auth flood protection' },
  { key: 'route', name: 'Route match', description: 'Config route table lookup' },
  { key: 'auth', name: 'Authentication', description: 'JWT signature, issuer, audience, denylist' },
  { key: 'authz', name: 'Authorization', description: 'Coarse role check for this route' },
  { key: 'user-limit', name: 'Route rate limit', description: 'Per-user or per-IP route budget' },
  { key: 'body', name: 'Body guard', description: 'Byte limit enforced while streaming' },
  { key: 'cache', name: 'Cache lookup', description: 'Answer without calling the upstream' },
  { key: 'proxy', name: 'Proxy', description: 'Pick instance, breaker, stream upstream' },
  { key: 'response', name: 'Response shaping', description: 'Filter hop-by-hop and unsafe headers' },
  { key: 'output', name: 'Output headers', description: 'Request id, cache and trace headers' },
  { key: 'accounting', name: 'Accounting', description: 'Metrics and access log' },
] as const;

export const STAGES = STAGE_DEFINITIONS.map((stage, index) => ({ ...stage, index }));

const STAGE_INDEX = Object.fromEntries(STAGES.map((stage) => [stage.key, stage.index])) as Record<string, number>;

export function parseTrace(trace: string | null): Map<string, string> {
  const entries = new Map<string, string>();
  if (!trace) return entries;
  for (const part of trace.split(';')) {
    const separator = part.indexOf('=');
    if (separator <= 0) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (key) entries.set(key, value);
  }
  return entries;
}

interface GatewayErrorBody {
  code?: string;
  message?: string;
}

const CODE_STAGE: Record<string, string> = {
  INVALID_TOKEN: 'auth',
  TOKEN_EXPIRED: 'auth',
  AUTH_UNAVAILABLE: 'auth',
  FORBIDDEN: 'authz',
  ROUTE_NOT_FOUND: 'route',
  PAYLOAD_TOO_LARGE: 'body',
  RATE_LIMITED: 'ip-limit',
  OVERLOADED: 'shed',
  UPSTREAM_ERROR: 'proxy',
  UPSTREAM_TIMEOUT: 'proxy',
  UPSTREAM_UNAVAILABLE: 'proxy',
};

function errorBody(response: LabResponse): GatewayErrorBody {
  if (response.json && typeof response.json === 'object') {
    const body = response.json as GatewayErrorBody;
    return { code: body.code, message: body.message };
  }
  return {};
}

function terminalFromTrace(trace: Map<string, string>, status: number): string | null {
  if (trace.get('error') === 'OVERLOADED') return 'shed';
  if (trace.get('error') === 'ROUTE_NOT_FOUND') return 'route';
  if (trace.get('auth') === 'missing' || trace.get('auth') === 'fail') return 'auth';
  if (trace.get('authz') === '403') return 'authz';
  if (trace.get('rl_ip') === '429') return 'ip-limit';
  if (trace.get('rl') === '429') return 'user-limit';
  if (trace.get('body') === '413') return 'body';
  if (trace.get('cache') === 'hit' || trace.get('cache') === 'stale') return 'cache';
  if (trace.get('proxy') && status >= 500 && !trace.get('cache')) return 'proxy';
  if (status === 429) return 'ip-limit';
  return null;
}

function terminalFromInference(response: LabResponse, status: number): string | null {
  if (response.networkError) return null;
  const { code } = errorBody(response);
  if (code && CODE_STAGE[code]) {
    if (code === 'RATE_LIMITED') {
      return response.headers['x-ratelimit-limit'] ? 'user-limit' : 'ip-limit';
    }
    return CODE_STAGE[code] ?? null;
  }
  if (response.headers['x-cache'] === 'HIT' || response.headers['x-cache'] === 'STALE') return 'cache';
  if (status === 401) return 'auth';
  if (status === 403) return 'authz';
  if (status === 404) return 'route';
  if (status === 413) return 'body';
  if (status === 429) return 'ip-limit';
  if (status === 502 || status === 503 || status === 504) return 'proxy';
  return null;
}

export function analyzeResponse(response: LabResponse): LabAnalysis {
  const trace = parseTrace(response.trace);
  const measured = Boolean(response.trace);
  const status = response.status;
  const gatewayError = response.headers['x-gateway-error'] === 'true';
  const body = errorBody(response);

  const terminalKey = response.networkError
    ? null
    : terminalFromTrace(trace, status) ?? terminalFromInference(response, status);
  const terminalIndex = terminalKey ? (STAGE_INDEX[terminalKey] ?? null) : null;

  const cacheOutcome = trace.get('cache') ?? response.headers['x-cache']?.toLowerCase() ?? null;

  const stages: LabAnalysisStage[] = STAGES.map((stage) => {
    const origin: LabAnalysisStage['origin'] = measured ? (hasTraceEntry(trace, stage.key) ? 'measured' : 'inferred') : 'inferred';
    let stageStatus: LabAnalysisStage['status'] = 'passed';
    if (response.networkError) stageStatus = 'unknown';
    else if (terminalIndex !== null) {
      if (stage.index < terminalIndex) stageStatus = 'passed';
      else if (stage.index === terminalIndex) stageStatus = 'stopped';
      else stageStatus = 'skipped';
    }
    const cacheIndex = STAGE_INDEX.cache ?? Number.MAX_SAFE_INTEGER;
    if (cacheOutcome === 'hit' && stage.index > cacheIndex) {
      stageStatus = 'skipped';
    }

    let detail: string | null = null;
    let outcome: string | null = null;

    switch (stage.key) {
      case 'context':
        detail = trace.get('context') ?? null;
        break;
      case 'ip-limit':
        detail = trace.get('rl_ip') ?? null;
        break;
      case 'route':
        detail = trace.get('route') ?? null;
        break;
      case 'auth':
        detail = trace.get('auth') ?? null;
        break;
      case 'authz':
        detail = trace.get('authz') ?? null;
        break;
      case 'user-limit':
        detail = trace.get('rl') ?? null;
        break;
      case 'body':
        detail = trace.get('body') ?? null;
        break;
      case 'cache':
        detail = cacheOutcome ? cacheOutcome.toUpperCase() : null;
        break;
      case 'proxy':
        detail = trace.get('instance') ?? null;
        if (trace.get('upstream')) outcome = `upstream ${trace.get('upstream')}`;
        break;
      default:
        break;
    }

    if (stage.index === terminalIndex) {
      outcome = `${status || '—'} ${response.statusText}`.trim();
      if (body.code) outcome += ` · ${body.code}`;
      if (body.message) outcome += ` · ${body.message}`;
    }

    return {
      key: stage.key,
      name: stage.name,
      description: stage.description,
      index: stage.index,
      status: stageStatus,
      origin,
      detail,
      outcome,
    };
  });

  const terminal = terminalIndex !== null ? (stages[terminalIndex] ?? null) : null;
  const summary = buildSummary(response, terminal, measured, cacheOutcome, gatewayError);

  return {
    stages,
    terminal,
    measured,
    summary,
    networkError: Boolean(response.networkError),
  };
}

function hasTraceEntry(trace: Map<string, string>, key: string): boolean {
  switch (key) {
    case 'context':
      return trace.has('context');
    case 'ip-limit':
      return trace.has('rl_ip');
    case 'route':
      return trace.has('route') || trace.get('error') === 'ROUTE_NOT_FOUND';
    case 'shed':
      return trace.get('error') === 'OVERLOADED';
    case 'auth':
      return trace.has('auth');
    case 'authz':
      return trace.has('authz');
    case 'user-limit':
      return trace.has('rl');
    case 'body':
      return trace.has('body');
    case 'cache':
      return trace.has('cache');
    case 'proxy':
      return trace.has('instance') || trace.has('upstream') || trace.has('proxy');
    default:
      return false;
  }
}

function buildSummary(
  response: LabResponse,
  terminal: LabAnalysisStage | null,
  measured: boolean,
  cacheOutcome: string | null,
  gatewayError: boolean,
): string {
  if (response.networkError) return `No response from the gateway: ${response.networkError}`;
  const origin = measured ? '' : ' (inferred)';

  if (cacheOutcome === 'hit') {
    return `Served from cache: ${response.status}${origin}`;
  }
  if (cacheOutcome === 'stale') {
    return `Served stale from cache: ${response.status}${origin}`;
  }
  if (terminal && terminal.status === 'stopped') {
    return `Ended at ${terminal.name}: ${response.status}${
      response.statusText ? ` ${response.statusText}` : ''
    }${origin}`;
  }
  if (gatewayError) return `Gateway error: ${response.status}${origin}`;
  return `Completed at Proxy: ${response.status}${response.statusText ? ` ${response.statusText}` : ''}${origin}`;
}
