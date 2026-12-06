import { useMemo, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import {
  ArrowRight,
  ChevronDown,
  CircleAlert,
  Database,
  Monitor,
  Play,
  RotateCcw,
  Send,
  Server,
  ShieldCheck,
  Sparkles,
  Square,
} from 'lucide-react';
import { useConfigQuery } from '../admin/hooks';
import { isAllowedLabPath, routePrefixes } from '../lab/allowlist';
import { explainResponse } from '../lab/explain';
import {
  barWidth,
  buildTimings,
  buildTraceView,
  describeCache,
  pickComparison,
  type Hop,
  type HopKey,
  type HopState,
} from '../lab/hops';
import { sendLabRequest } from '../lab/send';
import type { LabIdentity, LabResponse } from '../lab/types';
import { announce } from '../lib/announcer';
import { cn } from '../lib/cn';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Input, Select, Textarea } from '../components/ui/field';
import { CopyButton } from '../components/data/copy-button';

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'];

const IDENTITIES: { value: LabIdentity; label: string }[] = [
  { value: 'customer', label: 'as a customer' },
  { value: 'admin', label: 'as an admin' },
  { value: 'none', label: 'with no token' },
  { value: 'expired', label: 'with an expired token' },
  { value: 'wrong-audience', label: 'with a foreign token' },
  { value: 'wrong-role', label: 'with the wrong role' },
];

const FORGED = {
  'x-user-id': 'u_someone_else',
  'x-user-roles': 'admin',
  'x-internal-role': 'admin',
};

type StoryId = 'first' | 'repeat' | 'forged' | 'no-token';

const STORIES: { id: StoryId; label: string; note: string }[] = [
  { id: 'first', label: 'First call', note: 'Nothing is saved yet, so the service builds the answer.' },
  { id: 'repeat', label: 'Repeat call', note: 'The same request again. The cache may answer it instead.' },
  { id: 'forged', label: 'Forged header', note: 'The client tries to claim another identity.' },
  { id: 'no-token', label: 'No token', note: 'The same route, with no login at all.' },
];

const HOP_ICON: Record<HopKey, typeof Monitor> = {
  client: Monitor,
  proxy: ShieldCheck,
  cache: Database,
  upstream: Server,
  response: CircleAlert,
};

const STATE_RING: Record<HopState, string> = {
  active:
    'border-brand/60 bg-card shadow-[0_0_50px_-20px_rgba(79,240,189,0.9)] ring-1 ring-brand/20',
  passed: 'border-line bg-card',
  blocked: 'border-bad-line bg-bad-soft/50',
  skipped: 'border-line/70 bg-card/30',
};

function randomStoryPath(): string {
  return `/users/u_${Math.random().toString(36).slice(2, 6)}`;
}

export function TracePage() {
  const config = useConfigQuery();
  const prefixes = routePrefixes(config.data);

  const [method, setMethod] = useState('GET');
  const [path, setPath] = useState('/users/u_1');
  const [identity, setIdentity] = useState<LabIdentity>('customer');
  const [body, setBody] = useState('{"name":"Ada"}');
  const [response, setResponse] = useState<LabResponse | null>(null);
  const [history, setHistory] = useState<LabResponse[]>([]);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<StoryId | null>(null);
  const [selectedHop, setSelectedHop] = useState<HopKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [advanced, setAdvanced] = useState(false);

  const pausedRef = useRef(false);
  const stopRef = useRef(false);
  const storyPathRef = useRef<string | null>(null);

  const hasBody = method !== 'GET' && method !== 'HEAD';

  const send = async (
    input: { method: string; path: string; identity: LabIdentity; body?: string; headers?: Record<string, string> },
    storyStep: StoryId | null,
  ): Promise<LabResponse | null> => {
    if (!isAllowedLabPath(input.path, prefixes)) {
      setError('The console only sends to paths that exist in the gateway config, plus /nope.');
      return null;
    }
    setError(null);
    setBusy(true);
    setStep(storyStep);
    try {
      const result = await sendLabRequest({ ...input, headers: input.headers ?? {} });
      setResponse(result);
      setHistory((previous) => [...previous.slice(-19), result]);
      setPath(input.path);
      setSelectedHop(null);
      announce(explainResponse(result).headline);
      return result;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not send the request');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const storyInput = (id: StoryId) => {
    const storyPath = (storyPathRef.current ??= randomStoryPath());
    switch (id) {
      case 'first':
        return { method: 'GET', path: storyPath, identity: 'customer' as LabIdentity };
      case 'repeat':
        return { method: 'GET', path: storyPath, identity: 'customer' as LabIdentity };
      case 'forged':
        return { method: 'GET', path: '/whoami', identity: 'customer' as LabIdentity, headers: FORGED };
      case 'no-token':
        return { method: 'GET', path: storyPath, identity: 'none' as LabIdentity };
    }
  };

  const runStep = (id: StoryId) => {
    if (busy) return;
    storyPathRef.current ??= randomStoryPath();
    void send(storyInput(id), id);
  };

  const runStory = async () => {
    if (busy || playing) return;
    setPlaying(true);
    stopRef.current = false;
    storyPathRef.current = randomStoryPath();
    for (const story of STORIES) {
      if (stopRef.current) break;
      while (pausedRef.current && !stopRef.current) await wait(120);
      if (stopRef.current) break;
      await send(storyInput(story.id), story.id);
      await wait(900);
    }
    setPlaying(false);
  };

  const stopStory = () => {
    stopRef.current = true;
    setPlaying(false);
  };

  const sendTyped = () => {
    void send({ method, path, identity, body: hasBody && body.trim() ? body : undefined }, null);
  };

  const view = useMemo(() => (response ? buildTraceView(response) : null), [response]);
  const timings = useMemo(() => (response ? buildTimings(response) : []), [response]);
  const comparison = useMemo(() => pickComparison(history), [history]);

  const hops = view?.hops ?? placeholderHops(method, path, identity);
  const autoHop = view
    ? (view.hops.find((hop) => hop.state === 'blocked') ??
      view.hops.find((hop) => hop.state === 'active' && hop.key !== 'response') ??
      view.hops[0])
    : null;
  const focused = hops.find((hop) => hop.key === (selectedHop ?? autoHop?.key)) ?? hops[0]!;

  const activeStory = STORIES.find((story) => story.id === step) ?? null;
  const resultToken = view ? (view.cache === 'HIT' || view.cache === 'STALE' ? view.cache : String(view.status)) : null;

  return (
    <div className="space-y-10">
      <section>
        <p className="label-caps">Reverse proxy, made visible</p>
        <h1 className="mt-4 max-w-3xl text-[2.6rem] font-bold leading-[1.05] tracking-tight text-ink sm:text-6xl">
          See every hop of a request.
        </h1>
        <p className="mt-5 max-w-2xl text-base leading-relaxed text-ink-soft sm:text-lg">
          Send one call through your reverse proxy and watch where it goes: what gets stripped, whether the cache
          answers, and which server replies.
        </p>
      </section>

      <form
        className="flex flex-col gap-2 rounded-2xl border border-line bg-card p-2 sm:flex-row sm:items-center"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) sendTyped();
        }}
      >
        <label className="sr-only" htmlFor="trace-method">
          Method
        </label>
        <select
          id="trace-method"
          value={method}
          onChange={(event) => setMethod(event.target.value)}
          className="h-11 cursor-pointer rounded-xl bg-transparent px-2 text-sm font-semibold tracking-wide text-ink outline-none sm:px-3"
        >
          {METHODS.map((value) => (
            <option key={value} value={value} className="bg-card">
              {value}
            </option>
          ))}
        </select>
        <span className="hidden h-7 w-px bg-line sm:block" aria-hidden />
        <label className="sr-only" htmlFor="trace-path">
          Path
        </label>
        <input
          id="trace-path"
          value={path}
          onChange={(event) => setPath(event.target.value)}
          spellCheck={false}
          autoComplete="off"
          placeholder="/users/1"
          className="mono h-11 min-w-0 flex-1 rounded-xl bg-transparent px-3 text-[15px] text-ink outline-none placeholder:text-ink-faint"
        />
        <label className="sr-only" htmlFor="trace-identity">
          Who is sending it
        </label>
        <select
          id="trace-identity"
          value={identity}
          onChange={(event) => setIdentity(event.target.value as LabIdentity)}
          className="h-11 cursor-pointer rounded-xl bg-card-raised px-3 text-sm text-ink-soft outline-none"
        >
          {IDENTITIES.map((option) => (
            <option key={option.value} value={option.value} className="bg-card">
              {option.label}
            </option>
          ))}
        </select>
        <Button type="submit" size="lg" loading={busy && step === null} disabled={busy} className="sm:ml-1">
          <Send aria-hidden className="size-4" />
          Send request
        </Button>
      </form>

      {error ? (
        <p role="alert" className="rounded-xl border border-bad-line bg-bad-soft px-4 py-3 text-sm text-bad">
          {error}
        </p>
      ) : null}

      <section aria-label="Story">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-soft">
            <span className="font-semibold text-ink">{activeStory ? activeStory.label : 'Pick a step'}</span>
            {resultToken ? <span className="text-ink-faint"> · {resultToken}</span> : null}
          </p>
          <div className="flex items-center gap-3">
            <span className="text-[13px] text-ink-faint">
              {playing ? 'Hover to pause' : 'Each step sends a real request'}
            </span>
            {playing ? (
              <Button variant="secondary" size="sm" onClick={stopStory}>
                <Square aria-hidden className="size-3.5" />
                Stop
              </Button>
            ) : (
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => void runStory()}>
                <Play aria-hidden className="size-3.5" />
                Play story
              </Button>
            )}
          </div>
        </div>

        <ol
          className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4"
          onMouseEnter={() => {
            pausedRef.current = true;
          }}
          onMouseLeave={() => {
            pausedRef.current = false;
          }}
        >
          {STORIES.map((story, index) => {
            const active = step === story.id;
            return (
              <li key={story.id}>
                <button
                  type="button"
                  disabled={busy || playing}
                  onClick={() => runStep(story.id)}
                  title={story.note}
                  className="group w-full cursor-pointer text-left disabled:cursor-progress"
                >
                  <span className="mono text-[11px] text-ink-faint">{String(index + 1).padStart(2, '0')}</span>
                  <span
                    className={cn(
                      'mt-0.5 block truncate text-sm transition-colors',
                      active ? 'font-semibold text-ink' : 'text-ink-soft group-hover:text-ink',
                    )}
                  >
                    {story.label}
                  </span>
                  <span
                    className={cn(
                      'mt-2 block h-[3px] w-full rounded-full transition-colors',
                      active ? 'bg-brand shadow-[0_0_10px_rgba(79,240,189,0.8)]' : 'bg-line group-hover:bg-line-strong',
                    )}
                    aria-hidden
                  />
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      <section aria-label="Hops">
        <ol className="grid gap-3 md:grid-cols-3 xl:grid-cols-5">
          {hops.map((hop) => (
            <li key={hop.key} className="relative min-w-0">
              <HopCard hop={hop} selected={hop.key === focused.key} onSelect={() => setSelectedHop(hop.key)} />
              {hop.index < 5 ? (
                <ArrowRight
                  aria-hidden
                  className="absolute -right-3 top-1/2 hidden size-4 -translate-y-1/2 text-ink-faint xl:block"
                />
              ) : null}
            </li>
          ))}
        </ol>
      </section>

      <section
        aria-live="polite"
        className="rounded-2xl border border-line bg-card-raised px-5 py-4"
      >
        <p className="label-caps">
          {activeStory ? activeStory.label : response ? 'Your request' : 'Ready'} · {focused.title}
        </p>
        <p className="mt-2 text-[17px] leading-relaxed text-ink">{focused.summary}</p>
        {!view ? (
          <p className="mt-1 text-sm text-ink-faint">
            Nothing has been sent yet. Pick a step above, or press <span className="text-ink-soft">Send request</span>.
          </p>
        ) : null}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-[var(--radius-card)] border border-line bg-card p-5 sm:p-6">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-lg font-semibold tracking-tight text-ink">Step by step</h2>
            {response ? (
              <span className="mono text-xs text-ink-faint">{response.requestId ?? 'no request id'}</span>
            ) : null}
          </div>
          <ul className="mt-2">
            {timings.length > 0 ? (
              timings.map((timing) => (
                <li
                  key={timing.key}
                  className="flex items-center justify-between gap-3 border-t border-line/80 py-3 text-[15px] first:border-t-0"
                >
                  <span className={cn('flex items-center gap-2', timing.ms === null ? 'text-ink-faint' : 'text-ink-soft')}>
                    <span
                      aria-hidden
                      className={cn(
                        'size-1.5 rounded-full',
                        timing.measured ? 'bg-brand' : 'border border-ink-faint',
                      )}
                    />
                    {timing.label}
                  </span>
                  <span className={cn('mono num text-ink', timing.ms === null && 'text-ink-faint')}>
                    {timing.ms === null ? 'not reached' : `${timing.ms} ms`}
                  </span>
                </li>
              ))
            ) : (
              <li className="py-6 text-sm text-ink-faint">
                Send a request to see how long each step took.
              </li>
            )}
          </ul>
          <p className="mt-2 text-xs leading-relaxed text-ink-faint">
            Filled dot: measured by the gateway. Hollow dot: estimated from the total, in order.
          </p>
        </section>

        <section className="rounded-[var(--radius-card)] border border-line bg-card p-5 sm:p-6">
          <h2 className="text-lg font-semibold tracking-tight text-ink">First call vs repeat call</h2>
          {comparison ? (
            <div className="mt-4 space-y-4">
              <Bar
                label={`First call (${comparison.first.headers['x-cache'] ?? 'no cache'})`}
                ms={comparison.first.durationMs}
                slowest={Math.max(comparison.first.durationMs, comparison.repeat.durationMs)}
                tone="warn"
              />
              <Bar
                label={`Repeat call (${comparison.repeat.headers['x-cache'] ?? 'no cache'})`}
                ms={comparison.repeat.durationMs}
                slowest={Math.max(comparison.first.durationMs, comparison.repeat.durationMs)}
                tone="brand"
              />

              <dl className="mt-2 border-t border-line/80 pt-3 text-[15px]">
                <Row label="Answer" value={describeCache(comparison.repeat)} />
                <Row label="Served by" value={buildTraceView(comparison.repeat).instance ?? 'the cache, no service called'} />
                <Row label="X-Cache" value={comparison.repeat.headers['x-cache']?.toUpperCase() ?? '—'} mono />
              </dl>
            </div>
          ) : (
            <div className="mt-6 space-y-3 text-sm text-ink-soft">
              <p>
                {response && response.ok
                  ? 'Send the same call one more time. The second answer usually comes from the cache instead of the service.'
                  : 'Send the same call twice: the first one asks the service, the second one may never leave the gateway.'}
              </p>
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => void send(response ? response.request : { method, path, identity }, null)}
              >
                <RotateCcw aria-hidden className="size-4" />
                Send the same call again
              </Button>
            </div>
          )}
        </section>
      </div>

      <section className="rounded-[var(--radius-card)] border border-line bg-card">
        <button
          type="button"
          aria-expanded={advanced}
          onClick={() => setAdvanced((open) => !open)}
          className="flex w-full cursor-pointer items-center justify-between gap-3 px-5 py-4 text-left sm:px-6"
        >
          <span>
            <span className="font-semibold text-ink">Send something else</span>
            <span className="mt-0.5 block text-sm text-ink-soft">
              Method, path, body and identity of your own. The gateway does not parse the body.
            </span>
          </span>
          <ChevronDown
            aria-hidden
            className={cn('size-5 shrink-0 text-ink-faint transition-transform', advanced && 'rotate-180')}
          />
        </button>

        {advanced ? (
          <div className="space-y-3 border-t border-line/80 px-5 py-5 sm:px-6">
            <div className="grid gap-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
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
                hint={prefixes.length > 0 ? `Routes: ${prefixes.join('  ')}` : undefined}
              />
            </div>
            <Select
              label="Who is sending it"
              value={identity}
              onChange={(value) => setIdentity(value as LabIdentity)}
              options={IDENTITIES}
            />
            {hasBody ? (
              <Textarea label="Body" value={body} onChange={(event) => setBody(event.target.value)} />
            ) : null}
            <Button disabled={busy} onClick={sendTyped} loading={busy && step === null}>
              <Send aria-hidden className="size-4" />
              Send request
            </Button>
          </div>
        ) : null}
      </section>

      {response ? <RawResponse response={response} onClear={() => setResponse(null)} /> : null}

      <p className="text-sm text-ink-faint">
        Curious about the six checks behind these five hops? <Link to="/start" className="text-ink-soft underline-offset-4 hover:text-brand hover:underline">Read what the gateway does</Link>.
      </p>
    </div>
  );
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** The five hops before anything has been sent: structure without a result. */
function placeholderHops(method: string, path: string, identity: LabIdentity): Hop[] {
  const word = IDENTITIES.find((option) => option.value === identity)?.label ?? 'as a customer';
  return [
    {
      key: 'client',
      index: 1,
      title: 'Client',
      summary: `Sends ${method} ${path} ${word}.`,
      lines: [],
      badge: null,
      state: 'passed',
    },
    {
      key: 'proxy',
      index: 2,
      title: 'Reverse proxy',
      summary: 'Strips identity headers, then checks the token, the role and the limits.',
      lines: [],
      badge: null,
      state: 'passed',
    },
    {
      key: 'cache',
      index: 3,
      title: 'Cache',
      summary: 'Is the answer already stored?',
      lines: [],
      badge: null,
      state: 'passed',
    },
    {
      key: 'upstream',
      index: 4,
      title: 'Upstream',
      summary: 'The service behind the route builds the answer.',
      lines: [],
      badge: null,
      state: 'passed',
    },
    {
      key: 'response',
      index: 5,
      title: 'Response',
      summary: 'Sent back to the client.',
      lines: [],
      badge: null,
      state: 'passed',
    },
  ];
}

function HopCard({ hop, selected, onSelect }: { hop: Hop; selected: boolean; onSelect: () => void }) {
  const Icon = HOP_ICON[hop.key];
  const dim = hop.state === 'skipped';

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        'flex h-full w-full cursor-pointer flex-col rounded-2xl border p-4 text-left transition-colors',
        STATE_RING[hop.state],
        dim && 'opacity-55',
        selected && hop.state !== 'blocked' && 'border-brand',
      )}
    >
      <span className="flex items-center justify-between">
        <Icon aria-hidden className={cn('size-[18px]', hop.state === 'skipped' ? 'text-ink-faint' : 'text-ink-soft')} />
        <span className="mono text-xs text-ink-faint">{String(hop.index).padStart(2, '0')}</span>
      </span>
      <span className="mt-3 block font-semibold text-ink">{hop.title}</span>
      <span className="mt-1 block text-sm leading-relaxed text-ink-soft">
        {hop.badge ? (
          <Badge tone={hop.badge.tone} className="mr-1.5 px-2 py-0 text-xs">
            {hop.badge.label}
          </Badge>
        ) : null}
        {hop.summary}
      </span>
      {hop.lines.length > 0 ? (
        <span className="mono mt-3 block space-y-0.5 rounded-lg border border-line bg-page p-2 text-[11px] leading-5">
          {hop.lines.map((line) => (
            <span
              key={line.text}
              className={cn('block truncate', line.tone === 'bad' ? 'text-bad line-through decoration-bad/60' : 'text-brand')}
            >
              {line.text}
            </span>
          ))}
        </span>
      ) : null}
    </button>
  );
}

function Bar({ label, ms, slowest, tone }: { label: string; ms: number; slowest: number; tone: 'brand' | 'warn' }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-ink-soft">{label}</span>
        <span className="mono num text-ink">{Math.round(ms)} ms</span>
      </div>
      <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-page">
        <div
          className={cn('h-full rounded-full', tone === 'brand' ? 'bg-brand' : 'bg-warn')}
          style={{ width: `${barWidth(ms, slowest)}%` }}
        />
      </div>
    </div>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-t border-line/60 py-2 first:border-t-0">
      <dt className="text-ink-soft">{label}</dt>
      <dd className={cn('text-right text-ink', mono && 'mono')}>{value}</dd>
    </div>
  );
}

function RawResponse({ response, onClear }: { response: LabResponse; onClear: () => void }) {
  const [open, setOpen] = useState(false);
  const headers = Object.entries(response.headers).sort(([a], [b]) => a.localeCompare(b));
  const pretty = response.json ? JSON.stringify(response.json, null, 2) : response.bodyText;

  return (
    <section className="rounded-[var(--radius-card)] border border-line bg-card">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full cursor-pointer flex-wrap items-center gap-2 px-5 py-4 text-left sm:px-6"
      >
        <ChevronDown
          aria-hidden
          className={cn('size-4 text-ink-faint transition-transform', open && 'rotate-180')}
        />
        <span className="font-semibold text-ink">What came back</span>
        <Badge tone={response.status < 300 ? 'ok' : response.status < 500 ? 'warn' : 'bad'}>
          {response.status || 'no response'}
        </Badge>
        <span className="mono text-sm text-ink-faint">{Math.round(response.durationMs)} ms</span>
        {response.requestId ? (
          <span className="mono truncate text-sm text-ink-faint">{response.requestId}</span>
        ) : null}
      </button>

      {open ? (
        <div className="space-y-4 border-t border-line/80 px-5 py-4 sm:px-6">
          {response.networkError ? (
            <p className="rounded-lg border border-bad-line bg-bad-soft p-2 text-sm text-bad">{response.networkError}</p>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            {response.requestId ? <CopyButton value={response.requestId} label="Copy request id" /> : null}
            <Button variant="ghost" size="sm" onClick={onClear}>
              <RotateCcw aria-hidden className="size-4" />
              Clear
            </Button>
            <Link to="/traffic" className="text-sm text-ink-soft underline-offset-4 hover:text-brand hover:underline">
              See it in Traffic
            </Link>
          </div>

          <div>
            <p className="mb-1 text-sm font-medium text-ink">Headers</p>
            <ul className="mono max-h-56 overflow-auto rounded-lg bg-page p-3 text-[12px] leading-6">
              {headers.map(([name, value]) => (
                <li key={name} className="flex gap-2">
                  <span className="w-44 shrink-0 text-ink-faint">{name}</span>
                  <span className="min-w-0 break-all text-ink">{value}</span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <p className="mb-1 text-sm font-medium text-ink">
              Body · {response.bodyBytes} bytes{response.truncated ? ' · truncated at 256 KB' : ''}
            </p>
            <pre className="mono max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-page p-3 text-[12px] leading-6">
              {pretty || (response.bodyBytes > 0 ? '[binary content omitted]' : '[empty body]')}
            </pre>
          </div>

          {response.trace ? (
            <div>
              <p className="mb-1 flex items-center gap-2 text-sm font-medium text-ink">
                <Sparkles aria-hidden className="size-4 text-brand" />
                Trace sent by the gateway
              </p>
              <pre className="mono overflow-x-auto rounded-lg bg-page p-3 text-[12px] leading-6 text-ink-soft">
                {response.trace}
              </pre>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
