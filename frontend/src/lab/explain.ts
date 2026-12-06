import { analyzeResponse, type STAGES } from './stage-map';
import type { LabAnalysis, LabResponse } from './types';

/**
 * The gateway has fourteen internal stages. Fourteen is the right number for
 * the code and the wrong number for a person looking at a screen, so this
 * module folds them into six steps and writes the result in plain English.
 *
 * Pure functions only: no React, no fetching. Covered by `explain.test.ts`.
 */

export type StepStatus = 'ok' | 'blocked' | 'skipped' | 'unknown';

export interface PlainStep {
  key: string;
  /** What the step is, in words a person who is not gateway expert can read. */
  title: string;
  /** What happened at this step. */
  detail: string;
  status: StepStatus;
  /** The internal stage names that make up this step. */
  stageKeys: string[];
}

export type ResultTone = 'ok' | 'warn' | 'bad' | 'neutral';

export interface PlainResult {
  /** One short sentence: what happened. */
  headline: string;
  /** Two short sentences: why, and where. */
  explanation: string;
  tone: ResultTone;
  steps: PlainStep[];
  /** Title of the step that stopped the request, if any. */
  stoppedAt: string | null;
  /** True when the gateway sent `x-gateway-trace`, so the path is measured. */
  measured: boolean;
}

type Stage = (typeof STAGES)[number];
type AnalysisStage = LabAnalysis['stages'][number];

export const STEP_GROUPS: { key: string; title: string; stageKeys: string[] }[] = [
  { key: 'received', title: 'Gateway took the request', stageKeys: ['context', 'shed', 'cors'] },
  { key: 'route', title: 'Found a matching route', stageKeys: ['route'] },
  { key: 'identity', title: 'Checked who you are', stageKeys: ['auth', 'authz'] },
  { key: 'limits', title: 'Checked limits and size', stageKeys: ['ip-limit', 'user-limit', 'body'] },
  { key: 'cache', title: 'Looked for a saved copy', stageKeys: ['cache'] },
  { key: 'forward', title: 'Sent it to the service', stageKeys: ['proxy', 'response', 'output', 'accounting'] },
];

/** Plain one-liners for the six steps, used by the explanation pages. */
export const STEP_HELP: Record<string, string> = {
  received: 'The gateway is healthy enough to take the work, and tags the request with an id.',
  route: 'The path is looked up in the config file to find which service answers it.',
  identity: 'The login token is verified, then the role is checked against the route.',
  limits: 'Two rate limiters (per IP, then per user) plus the body size limit for the route.',
  cache: 'A saved answer ends the request here, without calling any service.',
  forward: 'Pick an instance, skip any with an open circuit, stream the reply back.',
};

function find(analysis: LabAnalysis, key: string): AnalysisStage | undefined {
  return analysis.stages.find((stage) => stage.key === key);
}

function traceEntry(analysis: LabAnalysis, stage: Stage['key']): string | null {
  return find(analysis, stage)?.detail ?? null;
}

function stepStatus(children: AnalysisStage[], networkError: boolean): StepStatus {
  if (children.some((child) => child.status === 'stopped')) return 'blocked';
  if (children.every((child) => child.status === 'skipped')) return 'skipped';
  if (networkError) return 'unknown';
  if (children.some((child) => child.status === 'unknown')) return 'unknown';
  return 'ok';
}

function describeStep(key: string, children: AnalysisStage[], analysis: LabAnalysis): string {
  const blocked = children.find((child) => child.status === 'stopped');

  switch (key) {
    case 'received': {
      if (blocked?.key === 'shed') return 'The gateway is too busy right now, so it turned this away.';
      if (analysis.networkError) return 'No answer came back from the gateway.';
      const context = traceEntry(analysis, 'context');
      if (!context || context === 'ok') return 'Accepted and tagged with a request id.';
      return `Accepted, request id assigned (${context}).`;
    }
    case 'route': {
      if (blocked) return 'No route in the config matches this address.';
      const route = traceEntry(analysis, 'route');
      return route ? `Matched the "${route}" route.` : 'Matched a route from the config file.';
    }
    case 'identity': {
      if (blocked?.key === 'authz') return 'You are signed in, but your role is not allowed on this route.';
      if (blocked?.key === 'auth') return 'The login token is missing, expired or not valid.';
      const auth = traceEntry(analysis, 'auth');
      if (auth === 'optional') return 'No token sent. This route allows that.';
      if (auth === 'ok' || auth === 'required') return 'Token is valid, and the role is allowed.';
      if (auth === 'none') return 'This route does not ask for a login.';
      const authz = traceEntry(analysis, 'authz');
      return authz ? `Role check passed (${authz}).` : 'Login and permissions passed.';
    }
    case 'limits': {
      if (blocked?.key === 'body') return 'The request body is bigger than this route allows.';
      if (blocked?.key === 'user-limit' || blocked?.key === 'ip-limit') {
        return 'Too many requests in the current window. Nothing was sent to the service.';
      }
      const limit = traceEntry(analysis, 'user-limit') ?? traceEntry(analysis, 'ip-limit');
      if (limit && limit.startsWith('ok:')) return `${limit.slice(3)} requests left in this window.`;
      return 'Inside the rate limit, and the body size is fine.';
    }
    case 'cache': {
      const cache = traceEntry(analysis, 'cache');
      if (analysis.networkError) return 'Unknown.';
      if (cache === 'HIT') return 'Found a saved copy, so the service was not called.';
      if (cache === 'STALE') return 'The service failed, so an older saved copy was used.';
      if (cache === 'BYPASS') return 'Caching is off for this request.';
      return 'Nothing saved for this request yet.';
    }
    default: {
      if (blocked) {
        if (analysis.terminal?.key === 'proxy') return 'The service could not be reached, or it failed.';
        return blocked.outcome ?? 'Stopped here.';
      }
      const instance = traceEntry(analysis, 'proxy');
      if (instance) return `Answered by ${prettyInstance(instance)}.`;
      return 'The response came back from the service.';
    }
  }
}

/** `http://127.0.0.1:3001` -> `127.0.0.1:3001` */
export function prettyInstance(value: string): string {
  return value.replace(/^https?:\/\//, '').replace(/\/$/, '');
}

export function explainResponse(response: LabResponse, analysis: LabAnalysis = analyzeResponse(response)): PlainResult {
  const steps: PlainStep[] = STEP_GROUPS.map((group) => {
    const children = group.stageKeys
      .map((key) => find(analysis, key))
      .filter((stage): stage is AnalysisStage => Boolean(stage));
    return {
      key: group.key,
      title: group.title,
      detail: describeStep(group.key, children, analysis),
      status: stepStatus(children, analysis.networkError),
      stageKeys: group.stageKeys,
    };
  });

  const blockedStep = steps.find((step) => step.status === 'blocked') ?? null;
  const { headline, explanation, tone } = summarize(response, analysis, blockedStep);

  return {
    headline,
    explanation,
    tone,
    steps,
    stoppedAt: blockedStep?.title ?? null,
    measured: analysis.measured,
  };
}

function ms(value: number): string {
  return value < 1 ? 'under 1 ms' : `${Math.round(value)} ms`;
}

function where(analysis: LabAnalysis): string | null {
  const instance = traceEntry(analysis, 'proxy');
  return instance ? prettyInstance(instance) : null;
}

function clean(text: string | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

function summarize(
  response: LabResponse,
  analysis: LabAnalysis,
  blocked: PlainStep | null,
): { headline: string; explanation: string; tone: ResultTone } {
  if (response.networkError) {
    return {
      headline: 'The gateway did not answer',
      explanation: `${clean(response.networkError)}. Check that the gateway is running, then try again.`,
      tone: 'bad',
    };
  }

  const status = response.status;
  const cache = traceEntry(analysis, 'cache');
  const port = where(analysis);
  const took = ms(response.durationMs);
  const errorBody = (response.json ?? {}) as { code?: string; message?: string };
  const reason = clean(errorBody.message);
  const withReason = reason ? ` The gateway said: “${reason}”.` : '';

  if (cache === 'HIT' || cache === 'STALE') {
    return {
      headline: `It worked — served from cache (${status})`,
      explanation: `The answer was already saved, so no service was called. It took ${took}.`,
      tone: 'ok',
    };
  }

  if (status === 200 || status === 201 || status === 204) {
    return {
      headline: `It worked (${status})`,
      explanation: port
        ? `The gateway forwarded the request to ${port} and returned the answer in ${took}.`
        : `The gateway forwarded the request and returned the answer in ${took}.`,
      tone: 'ok',
    };
  }

  if (status === 401) {
    return {
      headline: 'Blocked: not signed in',
      explanation: `The login check stopped it${blocked ? ` at “${blocked.title}”` : ''}. Send a valid token, or pick "Signed in as a customer".${withReason}`,
      tone: 'bad',
    };
  }

  if (status === 403) {
    return {
      headline: 'Blocked: your role is not allowed',
      explanation: `You are signed in, but this route does not allow your role.${withReason}`,
      tone: 'bad',
    };
  }

  if (status === 404) {
    return {
      headline: 'No route for this address',
      explanation: 'Nothing in the config starts with this path, so the request never reached a service. Try /users/1.',
      tone: 'warn',
    };
  }

  if (status === 429) {
    return {
      headline: 'Blocked: too many requests',
      explanation: `You used up the request budget for this window. Wait for the window to reset, or send fewer requests.${withReason}`,
      tone: 'warn',
    };
  }

  if (status === 413) {
    return {
      headline: 'Blocked: the request body is too big',
      explanation: 'This route has a body size limit. Send a smaller body.',
      tone: 'warn',
    };
  }

  if (status === 503) {
    return {
      headline: 'No healthy service to send this to',
      explanation: 'Every instance for this route is down or its circuit breaker is open. Open Services to see which one.',
      tone: 'bad',
    };
  }

  if (status === 504) {
    return {
      headline: 'The service took too long',
      explanation: 'The gateway gave up waiting for the service and returned a timeout instead.',
      tone: 'bad',
    };
  }

  if (status === 502) {
    return {
      headline: 'The service did not answer properly',
      explanation: 'The gateway reached the service, but the reply was not usable.',
      tone: 'bad',
    };
  }

  if (status >= 500) {
    return {
      headline: `The service failed (${status})`,
      explanation: `The gateway passed the error back unchanged.${withReason}`,
      tone: 'bad',
    };
  }

  if (status >= 400) {
    return {
      headline: `The service rejected it (${status})`,
      explanation: `The gateway forwarded the request and the service replied with an error.${withReason}`,
      tone: 'warn',
    };
  }

  return {
    headline: `Finished with ${status}`,
    explanation: `The request came back in ${took}.`,
    tone: 'neutral',
  };
}
