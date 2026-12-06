import { useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  CircleSlash,
  Play,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { useConfigQuery } from '../admin/hooks';
import { isAllowedLabPath, routePrefixes } from '../lab/allowlist';
import { explainResponse, STEP_HELP, STEP_GROUPS, type PlainResult, type StepStatus } from '../lab/explain';
import { sendLabRequest, sendMany } from '../lab/send';
import type { LabIdentity, LabResponse } from '../lab/types';
import { announce } from '../lib/announcer';
import { formatMs } from '../lib/format';
import { cn } from '../lib/cn';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardHeader, PageHeader } from '../components/ui/card';
import { Input, Select, Textarea } from '../components/ui/field';
import { CopyButton } from '../components/data/copy-button';

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'];

const IDENTITIES: { value: LabIdentity; label: string }[] = [
  { value: 'customer', label: 'Signed in as a customer' },
  { value: 'none', label: 'Not signed in (no token)' },
  { value: 'admin', label: 'Signed in as an admin' },
  { value: 'expired', label: 'Token that has expired' },
  { value: 'wrong-audience', label: 'Token issued for another app' },
  { value: 'wrong-role', label: 'Signed in, but no permission' },
];

interface Preset {
  id: string;
  title: string;
  expect: string;
  method: string;
  path: string;
  identity: LabIdentity;
  body?: string;
  /** Extra headers sent by the browser, e.g. an identity a client tries to fake. */
  headers?: Record<string, string>;
}

const PRESETS: Preset[] = [
  {
    id: 'happy',
    title: 'Load a user',
    expect: 'Works. A users-service instance answers.',
    method: 'GET',
    path: '/users/1',
    identity: 'customer',
  },
  {
    id: 'replay',
    title: 'The same call again',
    expect: 'Usually served from cache, so no service is called.',
    method: 'GET',
    path: '/users/1',
    identity: 'customer',
  },
  {
    id: 'no-token',
    title: 'No token',
    expect: 'Blocked at the login check with 401.',
    method: 'GET',
    path: '/users/1',
    identity: 'none',
  },
  {
    id: 'expired',
    title: 'Expired token',
    expect: 'Blocked at the login check with 401 TOKEN_EXPIRED.',
    method: 'GET',
    path: '/users/1',
    identity: 'expired',
  },
  {
    id: 'role',
    title: 'Not allowed',
    expect: 'Signed in but lacking the role: 403 on /orders.',
    method: 'GET',
    path: '/orders/1',
    identity: 'wrong-role',
  },
  {
    id: 'unknown',
    title: 'Unknown path',
    expect: 'No route matches, so 404 before any service is called.',
    method: 'GET',
    path: '/nope',
    identity: 'none',
  },
  {
    id: 'spoof',
    title: 'Forged user header',
    expect: 'The gateway strips the fake header; the service sees the real user.',
    method: 'GET',
    path: '/whoami',
    identity: 'customer',
    headers: { 'x-user-id': 'u_someone_else', 'x-user-roles': 'admin', 'x-internal-role': 'admin' },
  },
  {
    id: 'create',
    title: 'Create a user',
    expect: 'A POST that works, and clears this route’s cache.',
    method: 'POST',
    path: '/users',
    identity: 'customer',
    body: '{"name":"Ada"}',
  },
];

type Trial =
  | { kind: 'single'; response: LabResponse }
  | { kind: 'burst'; name: string; note: string; results: LabResponse[] };

const STEP_ICON: Record<StepStatus, typeof Check> = {
  ok: Check,
  blocked: X,
  skipped: CircleSlash,
  unknown: AlertTriangle,
};

export function LabPage() {
  const config = useConfigQuery();
  const prefixes = routePrefixes(config.data);

  const [method, setMethod] = useState('GET');
  const [path, setPath] = useState('/users/1');
  const [identity, setIdentity] = useState<LabIdentity>('customer');
  const [body, setBody] = useState('{"name":"Ada"}');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [trial, setTrial] = useState<Trial | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const hasBody = method !== 'GET' && method !== 'HEAD';

  const runSingle = async (
    input: { method: string; path: string; identity: LabIdentity; body?: string; headers?: Record<string, string> },
    label: string,
  ) => {
    setFormError(null);
    if (!isAllowedLabPath(input.path, prefixes)) {
      setFormError('The console can only send requests to routes in the gateway config, plus /nope.');
      return;
    }
    setBusy(label);
    try {
      const response = await sendLabRequest({ ...input, headers: input.headers ?? {} });
      setTrial({ kind: 'single', response });
      announce(explainResponse(response).headline);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not send the request');
    } finally {
      setBusy(null);
    }
  };

  const runBurst = async (kind: 'rate-limit' | 'round-robin') => {
    setFormError(null);
    setBusy(kind);
    try {
      if (kind === 'rate-limit') {
        const results = await sendMany(
          Array.from({ length: 120 }, () => ({
            method: 'GET',
            path: '/whoami',
            headers: {},
            identity: 'customer' as LabIdentity,
            freshToken: true,
          })),
        );
        setTrial({
          kind: 'burst',
          name: 'Rate limit burst',
          note: '120 requests fired as one new user. The first ~100 fit in the per-user budget; the rest are stopped with 429 before reaching a service.',
          results,
        });
        announce(`Burst finished: ${counts(results)}`);
      } else {
        const results = await sendMany(
          Array.from({ length: 8 }, () => ({
            method: 'GET',
            path: '/whoami',
            headers: {},
            identity: 'customer' as LabIdentity,
          })),
        );
        setTrial({
          kind: 'burst',
          name: 'Round robin',
          note: 'Eight identical calls to /whoami. Round robin sends them to users-1 and users-2 in turn, which is why the instance changes.',
          results,
        });
        announce('Round robin finished');
      }
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'The experiment failed');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Free-form lab"
        description="Send any method, path, token and body through the gateway. The same six steps are explained in plain words, and the raw response is underneath."
        action={
          trial ? (
            <Button variant="secondary" size="sm" onClick={() => setTrial(null)}>
              Clear result
            </Button>
          ) : undefined
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:items-start">
        <div className="space-y-6">
          <Card>
            <CardHeader
              title="1. Pick something to send"
              description="Click a card and it is sent straight away."
              icon={<Play aria-hidden className="size-5" />}
            />
            <ul className="grid gap-2">
              {PRESETS.map((preset) => {
                const active = busy === preset.id;
                return (
                  <li key={preset.id}>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() =>
                        void runSingle(
                          {
                            method: preset.method,
                            path: preset.path,
                            identity: preset.identity,
                            body: preset.body,
                            headers: preset.headers,
                          },
                          preset.id,
                        )
                      }
                      className="w-full cursor-pointer rounded-xl border border-line p-3 text-left transition-colors hover:border-brand hover:bg-brand-soft/40 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-medium text-ink">{preset.title}</span>
                        <span className="mono text-ink-faint">
                          {preset.method} {preset.path}
                        </span>
                      </span>
                      <span className="mt-0.5 block text-sm text-ink-soft">
                        {active ? 'Sending…' : preset.expect}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>

          <Card>
            <CardHeader
              title="Experiments"
              description="Send many requests at once to see limits and load balancing."
            />
            <div className="space-y-2">
              <Button
                variant="secondary"
                className="w-full justify-between"
                disabled={busy !== null}
                loading={busy === 'rate-limit'}
                onClick={() => void runBurst('rate-limit')}
              >
                Rate limit burst
                <span className="text-sm font-normal text-ink-faint">120 requests</span>
              </Button>
              <Button
                variant="secondary"
                className="w-full justify-between"
                disabled={busy !== null}
                loading={busy === 'round-robin'}
                onClick={() => void runBurst('round-robin')}
              >
                Round robin
                <span className="text-sm font-normal text-ink-faint">8 requests</span>
              </Button>
            </div>
          </Card>

          <Card>
            <button
              type="button"
              className="flex w-full cursor-pointer items-center justify-between gap-2 text-left"
              aria-expanded={showAdvanced}
              onClick={() => setShowAdvanced((open) => !open)}
            >
              <span>
                <span className="text-lg font-semibold text-ink">Send something else</span>
                <span className="mt-0.5 block text-sm text-ink-soft">Choose the method, path, token and body yourself.</span>
              </span>
              <ChevronDown
                aria-hidden
                className={cn('size-5 shrink-0 text-ink-faint transition-transform', showAdvanced && 'rotate-180')}
              />
            </button>

            {showAdvanced ? (
              <div className="mt-4 space-y-3">
                <div className="grid grid-cols-[7rem_1fr] gap-2">
                  <Select
                    label="Method"
                    value={method}
                    onChange={setMethod}
                    options={METHODS.map((value) => ({ value, label: value }))}
                  />
                  <Input
                    label="Path"
                    value={path}
                    onChange={(event) => setPath(event.target.value)}
                    list="try-route-prefixes"
                    hint={prefixes.length > 0 ? `Routes: ${prefixes.join('  ')}` : undefined}
                  />
                  <datalist id="try-route-prefixes">
                    {prefixes.map((prefix) => (
                      <option key={prefix} value={prefix} />
                    ))}
                  </datalist>
                </div>

                <Select
                  label="Who is sending it"
                  value={identity}
                  onChange={(value) => setIdentity(value as LabIdentity)}
                  options={IDENTITIES}
                />

                {hasBody ? (
                  <Textarea
                    label="Body"
                    value={body}
                    onChange={(event) => setBody(event.target.value)}
                    hint="Sent exactly as written. The gateway never parses or rewrites it."
                  />
                ) : null}

                {formError ? (
                  <p role="alert" className="rounded-lg border border-bad-line bg-bad-soft px-3 py-2 text-sm text-bad">
                    {formError}
                  </p>
                ) : null}

                <Button
                  className="w-full"
                  loading={busy === 'custom'}
                  disabled={busy !== null}
                  onClick={() =>
                    void runSingle(
                      { method, path, identity, body: hasBody && body.trim() ? body : undefined },
                      'custom',
                    )
                  }
                >
                  <Send aria-hidden className="size-4" />
                  Send request
                </Button>
              </div>
            ) : null}
          </Card>
        </div>

        <div className="space-y-6">
          {!trial ? (
            <Card className="flex min-h-64 flex-col items-center justify-center text-center">
              <Sparkles aria-hidden className="size-8 text-brand" />
              <h2 className="mt-3 text-lg font-semibold text-ink">Nothing sent yet</h2>
              <p className="mt-1 max-w-sm text-sm text-ink-soft">
                Pick a card on the left. The answer appears here with the six steps the request went through.
              </p>
            </Card>
          ) : trial.kind === 'single' ? (
            <SingleResult
              response={trial.response}
              onRepeat={() => void runSingle(trial.response.request, 'repeat')}
              busy={busy === 'repeat'}
            />
          ) : (
            <BurstResult trial={trial} />
          )}

          <Card>
            <CardHeader title="Reading the steps" description="The same six steps appear on the Start here page." />
            <ul className="space-y-2 text-sm">
              {STEP_GROUPS.map((step) => (
                <li key={step.key} className="flex gap-2">
                  <span className="font-medium text-ink">{step.title}</span>
                  <span className="text-ink-soft">{STEP_HELP[step.key]}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-ink-faint">
              A full list of these requests is on <Link to="/traffic" className="text-brand underline">Live traffic</Link>.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}

function SingleResult({
  response,
  onRepeat,
  busy,
}: {
  response: LabResponse;
  onRepeat: () => void;
  busy: boolean;
}) {
  const result = useMemo(() => explainResponse(response), [response]);

  const toneClasses =
    result.tone === 'ok'
      ? 'border-ok-line bg-ok-soft'
      : result.tone === 'bad'
        ? 'border-bad-line bg-bad-soft'
        : result.tone === 'warn'
          ? 'border-warn-line bg-warn-soft'
          : 'border-line bg-page';

  const Icon = result.tone === 'ok' ? Check : result.tone === 'neutral' ? CircleSlash : AlertTriangle;
  const iconColor =
    result.tone === 'ok' ? 'text-ok' : result.tone === 'bad' ? 'text-bad' : result.tone === 'warn' ? 'text-warn' : 'text-ink-faint';

  return (
    <Card>
      <CardHeader
        title="2. What happened"
        action={
          <>
            <Badge tone="neutral">
              {response.request.method} {response.request.path}
            </Badge>
            <Button variant="secondary" size="sm" loading={busy} onClick={onRepeat}>
              <RotateCcw aria-hidden className="size-4" />
              Send again
            </Button>
          </>
        }
      />

      <div className={cn('rounded-xl border p-4', toneClasses)} role="status">
        <p className="flex items-center gap-2 text-xl font-semibold text-ink">
          <Icon aria-hidden className={cn('size-5 shrink-0', iconColor)} />
          {result.headline}
        </p>
        <p className="mt-1 text-sm text-ink-soft">{result.explanation}</p>
      </div>

      <Steps result={result} />

      <RawResponse response={response} />
    </Card>
  );
}

function Steps({ result }: { result: PlainResult }) {
  return (
    <div className="mt-5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-ink">Steps this request went through</h3>
        <span className="text-sm text-ink-faint">
          {result.measured
            ? 'Recorded by the gateway (x-gateway-trace)'
            : 'Inferred from the response — the gateway did not send a trace'}
        </span>
      </div>
      <ol className="space-y-1.5">
        {result.steps.map((step, index) => {
          const Icon = STEP_ICON[step.status];
          const tone =
            step.status === 'ok'
              ? 'text-ok'
              : step.status === 'blocked'
                ? 'text-bad'
                : step.status === 'unknown'
                  ? 'text-warn'
                  : 'text-ink-faint';
          return (
            <li
              key={step.key}
              className={cn(
                'flex items-start gap-3 rounded-xl border px-3 py-2',
                step.status === 'blocked'
                  ? 'border-bad-line bg-bad-soft'
                  : step.status === 'skipped'
                    ? 'border-line bg-page opacity-70'
                    : 'border-line',
              )}
              aria-current={step.status === 'blocked' ? 'step' : undefined}
            >
              <span className="mono mt-0.5 w-4 shrink-0 text-ink-faint">{index + 1}</span>
              <Icon aria-hidden className={cn('mt-1 size-4 shrink-0', tone)} />
              <div className="min-w-0">
                <p className="font-medium text-ink">
                  {step.title}
                  {step.status === 'blocked' ? <span className="ml-2 text-sm font-normal text-bad">stopped here</span> : null}
                  {step.status === 'skipped' ? <span className="ml-2 text-sm font-normal text-ink-faint">skipped</span> : null}
                </p>
                <p className="text-sm text-ink-soft">{step.detail}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function RawResponse({ response }: { response: LabResponse }) {
  const headers = Object.entries(response.headers).sort(([a], [b]) => a.localeCompare(b));
  const pretty = response.json ? JSON.stringify(response.json, null, 2) : response.bodyText;

  return (
    <details className="mt-5 rounded-xl border border-line">
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-3 py-2 text-sm font-medium text-ink">
        <ChevronDown aria-hidden className="size-4 text-ink-faint" />
        What the gateway sent back
        <Badge tone="neutral">{response.status || 'no response'}</Badge>
        <span className="text-ink-faint">{formatMs(response.durationMs)}</span>
        {response.requestId ? <span className="mono text-ink-faint">{response.requestId}</span> : null}
      </summary>
      <div className="space-y-3 border-t border-line p-3">
        {response.networkError ? (
          <p className="rounded-lg border border-bad-line bg-bad-soft p-2 text-sm text-bad">{response.networkError}</p>
        ) : null}

        {response.requestId ? (
          <div className="flex items-center gap-2">
            <span className="text-sm text-ink-soft">Request id</span>
            <code className="mono">{response.requestId}</code>
            <CopyButton value={response.requestId} label="Copy" />
            <Link to="/traffic" className="text-sm text-brand underline">
              See it in Live traffic
            </Link>
          </div>
        ) : null}

        <div>
          <p className="mb-1 text-sm font-medium text-ink">Headers</p>
          <ul className="mono max-h-52 overflow-auto rounded-lg bg-page p-2 text-[13px] leading-6">
            {headers.map(([name, value]) => (
              <li key={name} className="flex gap-2">
                <span className="w-48 shrink-0 text-ink-faint">{name}</span>
                <span className="min-w-0 break-all text-ink">{value}</span>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium text-ink">
            Body · {response.bodyBytes} bytes{response.truncated ? ' · truncated at 256 KB' : ''}
          </p>
          <pre className="mono max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-page p-2 text-[13px] leading-6">
            {pretty || (response.bodyBytes > 0 ? '[binary content omitted]' : '[empty body]')}
          </pre>
        </div>

        {response.trace ? (
          <div>
            <p className="mb-1 text-sm font-medium text-ink">Trace sent by the gateway</p>
            <pre className="mono overflow-x-auto rounded-lg bg-page p-2 text-[13px] leading-6">{response.trace}</pre>
          </div>
        ) : null}
      </div>
    </details>
  );
}

function counts(results: LabResponse[]): string {
  const byStatus = new Map<number, number>();
  for (const result of results) byStatus.set(result.status, (byStatus.get(result.status) ?? 0) + 1);
  return [...byStatus.entries()].map(([status, count]) => `${count} × ${status}`).join(', ');
}

function BurstResult({ trial }: { trial: Extract<Trial, { kind: 'burst' }> }) {
  const byStatus = new Map<number, LabResponse[]>();
  for (const result of trial.results) {
    const key = result.status;
    byStatus.set(key, [...(byStatus.get(key) ?? []), result]);
  }
  const instances = new Map<string, number>();
  for (const result of trial.results) {
    const instance = explainResponse(result).steps.find((step) => step.key === 'forward')?.detail ?? 'unknown';
    instances.set(instance, (instances.get(instance) ?? 0) + 1);
  }
  const succeeded = trial.results.filter((result) => result.status >= 200 && result.status < 300).length;

  return (
    <Card>
      <CardHeader
        title={trial.name}
        description={trial.note}
        action={<Badge tone={succeeded === trial.results.length ? 'ok' : 'warn'}>{counts(trial.results)}</Badge>}
      />
      <dl className="grid gap-3 sm:grid-cols-2">
        {[...byStatus.entries()]
          .sort(([a], [b]) => a - b)
          .map(([status, results]) => (
            <div key={status} className="rounded-xl border border-line p-4">
              <dt className="flex items-center gap-2">
                <Badge tone={status < 300 ? 'ok' : status < 500 ? 'warn' : 'bad'}>{status}</Badge>
                <span className="text-sm text-ink-soft">
                  {status < 300 ? 'succeeded' : status === 429 ? 'over the rate limit' : 'rejected'}
                </span>
              </dt>
              <dd className="mt-1 text-2xl font-semibold text-ink">
                {results.length}
                <span className="ml-1 text-sm font-normal text-ink-faint">requests</span>
              </dd>
            </div>
          ))}
      </dl>
      {trial.name === 'Round robin' ? (
        <div className="mt-4">
          <p className="mb-1 text-sm font-medium text-ink">Which instance answered</p>
          <ul className="space-y-1 text-sm text-ink-soft">
            {[...instances.entries()].map(([instance, count]) => (
              <li key={instance} className="flex items-center gap-2">
                <ArrowRight aria-hidden className="size-4 text-brand" />
                <span className="mono">{instance}</span>
                <span className="text-ink-faint">× {count}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {trial.name === 'Rate limit burst' ? (
        <div className="mt-4 rounded-xl border border-warn-line bg-warn-soft p-3 text-sm text-warn">
          Each rejected request still ran the cheap checks first (IP limit, routing, login) and stopped before the
          cache and the service. That is the whole point of the order.
        </div>
      ) : null}
    </Card>
  );
}
