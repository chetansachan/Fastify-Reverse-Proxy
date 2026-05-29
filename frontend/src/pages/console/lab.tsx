// [fastify-proxy]: draft implementation v1
import { useMemo, useState } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { FlaskConical, Plus, RotateCcw, Send, Trash2 } from 'lucide-react';
import { useConfigQuery } from '../../admin/hooks';
import type { LabIdentity, LabResponse } from '../../lab/types';
import { analyzeResponse } from '../../lab/stage-map';
import { SCENARIOS, makeScenarioContext } from '../../lab/scenarios';
import { isAllowedLabPath, routePrefixes } from '../../lab/allowlist';
import { sendLabRequest } from '../../lab/send';
import { announce } from '../../lib/announcer';
import { cn } from '../../lib/cn';
import { formatMs, truncate } from '../../lib/format';
import { PageHeader, Section } from '../../components/layout/page';
import { Badge, type Tone } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Input, Select, Textarea } from '../../components/ui/field';
import { PipelineLane } from '../../components/viz/pipeline-lane';
import { BurstGrid } from '../../components/viz/burst-grid';
import { CopyButton } from '../../components/data/copy-button';
import { EmptyState } from '../../components/data/states';
import { useDocumentTitle } from '../../app/layouts/root-layout';

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'];

const IDENTITY_OPTIONS: { value: LabIdentity; label: string }[] = [
  { value: 'none', label: 'No token' },
  { value: 'customer', label: 'Login as customer' },
  { value: 'admin', label: 'Login as admin' },
  { value: 'expired', label: 'Expired token' },
  { value: 'wrong-audience', label: 'Wrong audience' },
  { value: 'wrong-role', label: 'Wrong role (guest)' },
];

interface HeaderRow {
  key: string;
  value: string;
}

function statusTone(status: number): Tone {
  if (status === 0) return 'bad';
  if (status < 300) return 'ok';
  if (status < 400) return 'info';
  if (status < 500) return 'warn';
  return 'bad';
}

export function LabPage() {
  useDocumentTitle('Request Lab · Gateway Console');
  const config = useConfigQuery();
  const searchParams = useSearch({ strict: false }) as { method?: string; path?: string };

  const [method, setMethod] = useState(searchParams.method?.toUpperCase() || 'GET');
  const [path, setPath] = useState(searchParams.path || '/users/1');
  const [identity, setIdentity] = useState<LabIdentity>('customer');
  const [headers, setHeaders] = useState<HeaderRow[]>([{ key: '', value: '' }]);
  const [body, setBody] = useState('{"name":"Ada"}');
  const [sending, setSending] = useState(false);
  const [runningScenario, setRunningScenario] = useState<string | null>(null);
  const [selected, setSelected] = useState<LabResponse | null>(null);
  const [history, setHistory] = useState<LabResponse[]>([]);
  const [burst, setBurst] = useState<LabResponse[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  const prefixes = routePrefixes(config.data);
  const analysis = useMemo(() => (selected ? analyzeResponse(selected) : null), [selected]);
  const hasBody = method !== 'GET' && method !== 'HEAD';

  const extraHeaders = useMemo(
    () =>
      Object.fromEntries(
        headers
          .map((row) => [row.key.trim(), row.value] as const)
          .filter(([key]) => key.length > 0),
      ),
    [headers],
  );

  const record = (response: LabResponse) => {
    setSelected(response);
    setHistory((previous) => [response, ...previous].slice(0, 50));
    announce(analyzeResponse(response).summary);
  };

  const send = async () => {
    setFormError(null);
    if (!isAllowedLabPath(path, prefixes)) {
      setFormError('The Request Lab can only target the gateway and its configured route prefixes.');
      return;
    }

    setSending(true);
    try {
      const response = await sendLabRequest({
        method,
        path,
        headers: extraHeaders,
        body: hasBody && body.trim() ? body : undefined,
        identity,
      });
      setBurst([]);
      record(response);
    } finally {
      setSending(false);
    }
  };

  const runScenario = async (scenarioId: string) => {
    const scenario = SCENARIOS.find((entry) => entry.id === scenarioId);
    if (!scenario) return;
    setFormError(null);
    setRunningScenario(scenario.id);
    try {
      const results = await scenario.run(makeScenarioContext());
      setBurst(results);
      const last = results[results.length - 1] ?? null;
      if (last) {
        setSelected(last);
        setHistory((previous) => [...[...results].reverse(), ...previous].slice(0, 50));
      }
      const succeeded = results.filter((response) => response.status >= 200 && response.status < 300).length;
      announce(`${scenario.name} finished: ${results.length} requests, ${succeeded} succeeded.`);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Scenario failed');
    } finally {
      setRunningScenario(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="INTERACTIVE LAB"
        title="Request Lab"
        description="Send a real request through the gateway, then see which stage handled or stopped it. Stages marked inferred come from response headers; measured stages come from x-gateway-trace."
        actions={
          <Badge tone={analysis?.measured ? 'ok' : 'neutral'}>
            {analysis?.measured ? 'Trace measured' : 'Trace inferred'}
          </Badge>
        }
      />

      <div className="grid gap-5 xl:grid-cols-[19rem_minmax(0,1fr)_22rem]">
        <div className="space-y-4">
          <div className="rounded-sm border border-[#f0e3de]/15 bg-[#141312] p-4.5 shadow-xl">
            <h2 className="text-sm font-bold text-white uppercase tracking-wider mb-1">Request Builder</h2>
            <p className="text-xs text-[#a39d99] mb-3">Only configured route prefixes are targetable.</p>
            <div className="space-y-3">
              <div className="grid grid-cols-[6.5rem_1fr] gap-2">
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
                  list="route-prefixes"
                  hint={prefixes.length > 0 ? `Routes: ${prefixes.join(', ')}` : 'Route table not loaded yet'}
                />
                <datalist id="route-prefixes">
                  {prefixes.map((prefix) => (
                    <option key={prefix} value={prefix} />
                  ))}
                </datalist>
              </div>

              <Select
                label="Identity"
                value={identity}
                onChange={(value) => setIdentity(value as LabIdentity)}
                options={IDENTITY_OPTIONS}
              />

              <div>
                <p className="mb-1 text-xs font-medium text-ink-subtle">Headers</p>
                <div className="space-y-1">
                  {headers.map((row, index) => (
                    <div key={index} className="flex items-center gap-1">
                      <Input
                        label={`Header name ${index + 1}`}
                        hideLabel
                        placeholder="x-user-id"
                        value={row.key}
                        onChange={(event) =>
                          setHeaders((rows) =>
                            rows.map((entry, entryIndex) =>
                              entryIndex === index ? { ...entry, key: event.target.value } : entry,
                            ),
                          )
                        }
                      />
                      <Input
                        label={`Header value ${index + 1}`}
                        hideLabel
                        placeholder="value"
                        value={row.value}
                        onChange={(event) =>
                          setHeaders((rows) =>
                            rows.map((entry, entryIndex) =>
                              entryIndex === index ? { ...entry, value: event.target.value } : entry,
                            ),
                          )
                        }
                      />
                      <button
                        type="button"
                        className="rounded-xs p-1 text-ink-subtle hover:bg-panel"
                        aria-label={`Remove header ${index + 1}`}
                        onClick={() => setHeaders((rows) => rows.filter((_entry, entryIndex) => entryIndex !== index))}
                      >
                        <Trash2 aria-hidden className="size-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-1"
                  onClick={() => setHeaders((rows) => [...rows, { key: '', value: '' }])}
                >
                  <Plus aria-hidden className="size-3.5" /> Add header
                </Button>
              </div>

              {hasBody ? (
                <Textarea
                  label="Body"
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                  hint="Forwarded as-is; the gateway never parses it."
                />
              ) : null}

              {formError ? (
                <p role="alert" className="rounded-xs border border-bad/30 bg-bad-bg px-2 py-1.5 text-xs text-bad">
                  {formError}
                </p>
              ) : null}

              <Button className="w-full bg-[#ff5e1f] text-white hover:bg-[#ff7740] font-bold shadow-md glow-orange" onClick={() => void send()} loading={sending} disabled={Boolean(runningScenario)}>
                <Send aria-hidden className="size-4 shrink-0" /> Send request
              </Button>
            </div>
          </div>

          <div className="rounded-sm border border-[#f0e3de]/15 bg-[#141312] p-4.5 shadow-xl">
            <h2 className="text-sm font-bold text-white uppercase tracking-wider mb-1">Scenarios</h2>
            <p className="text-xs text-[#a39d99] mb-3">Scripted request sets with an expected outcome.</p>
            <div className="grid gap-2">
              {SCENARIOS.map((scenario) => (
                <button
                  key={scenario.id}
                  type="button"
                  disabled={sending || Boolean(runningScenario)}
                  onClick={() => void runScenario(scenario.id)}
                  className="rounded-sm border border-[#f0e3de]/10 bg-[#181615] p-3 text-left transition-all hover:border-[#ff5e1f]/40 hover:bg-[#1c1a19] disabled:opacity-40 cursor-pointer"
                >
                  <span className="flex items-center justify-between gap-2 text-xs font-bold text-white">
                    {scenario.name}
                    {runningScenario === scenario.id ? (
                      <span className="text-[10px] text-[#ff854d] font-mono">running…</span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-[#e2dedb]">{scenario.blurb}</span>
                  <span className="mt-1 block text-[10px] font-mono text-[#a39d99]">Expected: {scenario.expectation}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <section className="rounded-sm border border-[#f0e3de]/15 bg-[#141312] p-4.5 shadow-xl" aria-label="Pipeline">
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 border-b border-[#f0e3de]/10 pb-3">
              <div>
                <h2 className="flex items-center gap-2 text-base font-bold text-white">
                  <FlaskConical aria-hidden className="size-4 text-[#ff5e1f]" /> Pipeline
                </h2>
                <p className="text-xs text-[#a39d99] mt-0.5">
                  {analysis ? analysis.summary : 'Every request walks these 14 stages in order.'}
                </p>
              </div>
              {analysis?.terminal ? (
                <span className="rounded-xs border border-[#ff5e1f]/40 bg-[#ff5e1f]/10 px-2.5 py-1 text-xs font-semibold text-[#ff854d]">
                  {analysis.terminal.name}
                </span>
              ) : null}
            </div>
            <PipelineLane analysis={analysis} responseId={selected?.id ?? null} />
          </section>

          {burst.length > 0 ? (
            <BurstGrid responses={burst} selectedId={selected?.id ?? null} onSelect={record} />
          ) : null}

          <div className="rounded-sm border border-[#f0e3de]/15 bg-[#141312] p-4.5 shadow-xl">
            <div className="mb-3 border-b border-[#f0e3de]/10 pb-2.5">
              <h2 className="text-sm font-bold text-white uppercase tracking-wider">Request History</h2>
              <p className="text-xs text-[#a39d99] mt-0.5">Last 50 requests from this tab session.</p>
            </div>
            {history.length === 0 ? (
              <EmptyState title="No requests yet" body="Send one request or run a scenario to populate the history." />
            ) : (
              <ul className="max-h-64 space-y-1.5 overflow-auto scroll-region">
                {history.map((response) => (
                  <li key={response.id}>
                    <button
                      type="button"
                      onClick={() => setSelected(response)}
                      className={cn(
                        'flex w-full items-center gap-2.5 rounded-sm border px-3 py-2 text-left text-xs transition-all duration-100 cursor-pointer',
                        selected?.id === response.id
                          ? 'border-[#ff5e1f] bg-[#1a1817] shadow-sm ring-1 ring-[#ff5e1f]/40'
                          : 'border-[#f0e3de]/10 bg-[#161514] hover:border-[#ff5e1f]/30 hover:bg-[#191817]',
                      )}
                    >
                      <span
                        className={cn(
                          'num w-12 shrink-0 font-mono font-bold text-center px-1.5 py-0.5 rounded-xs text-[10px] border',
                          response.status >= 500
                            ? 'border-red-500/30 bg-red-950/40 text-red-400'
                            : response.status >= 400
                              ? 'border-amber-500/30 bg-amber-950/40 text-amber-400'
                              : response.status >= 200
                                ? 'border-emerald-500/30 bg-emerald-950/40 text-emerald-400'
                                : 'border-neutral-700 bg-neutral-900 text-neutral-400',
                        )}
                      >
                        {response.status || 'ERR'}
                      </span>
                      <span className="mono min-w-0 flex-1 truncate text-white">
                        <span className="font-bold text-[#ff854d] mr-1.5">{response.request.method}</span>
                        <span className="text-[#e2dedb]">{response.request.path}</span>
                      </span>
                      <span className="num text-xs font-mono text-[#a39d99] shrink-0">{formatMs(response.durationMs)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-sm border border-[#f0e3de]/15 bg-[#141312] p-4.5 shadow-xl">
            <h2 className="text-sm font-bold text-white uppercase tracking-wider mb-1">Response Inspector</h2>
            <p className="text-xs text-[#a39d99] mb-3">Bodies render as sanitized text.</p>
            {!selected ? (
              <EmptyState title="No response selected" body="Send a request to inspect status, headers and body." />
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={statusTone(selected.status)}>
                    {selected.status || 'ERR'} {selected.statusText}
                  </Badge>
                  <Badge tone={selected.headers['x-gateway-error'] === 'true' ? 'warn' : 'info'}>
                    {selected.headers['x-gateway-error'] === 'true' ? 'Gateway generated' : 'Upstream response'}
                  </Badge>
                  <Badge tone="neutral">{formatMs(selected.durationMs)}</Badge>
                </div>

                {selected.networkError ? (
                  <p className="rounded-xs border border-bad/30 bg-bad-bg px-2 py-1.5 text-xs text-bad">
                    {selected.networkError}
                  </p>
                ) : null}

                <div className="flex flex-wrap items-center gap-2">
                  {selected.requestId ? (
                    <>
                      <span className="mono min-w-0 truncate text-xs text-ink-subtle">{selected.requestId}</span>
                      <CopyButton value={selected.requestId} label="Copy ID" />
                      <Link
                        to="/ops/logs"
                        search={{ reqId: selected.requestId }}
                        className="text-xs text-ink underline"
                      >
                        Find in log
                      </Link>
                    </>
                  ) : null}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      void (async () => {
                        const response = await sendLabRequest(selected.request);
                        record(response);
                      })();
                    }}
                  >
                    <RotateCcw aria-hidden className="size-3.5" /> Replay
                  </Button>
                </div>

                <details className="rounded-xs border border-line-soft">
                  <summary className="cursor-pointer px-2 py-1.5 text-xs font-medium text-ink">
                    Headers ({Object.keys(selected.headers).length})
                  </summary>
                  <ul className="max-h-56 space-y-0.5 overflow-auto border-t border-line-soft px-2 py-2 scroll-region">
                    {Object.entries(selected.headers)
                      .sort(([a], [b]) => a.localeCompare(b))
                      .map(([name, value]) => (
                        <li key={name} className="mono flex gap-2 text-[11px]">
                          <span className="w-40 shrink-0 text-ink-subtle">{name}</span>
                          <span className="min-w-0 break-all text-ink">{value}</span>
                        </li>
                      ))}
                  </ul>
                </details>

                <div>
                  <p className="mb-1 text-xs font-medium text-ink-subtle">
                    Body · {selected.bodyBytes} bytes{selected.truncated ? ' · truncated at 256 KB' : ''}
                  </p>
                  <pre className="mono max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xs border border-line-soft bg-panel p-2 text-[11px] text-ink scroll-region">
                    {selected.json
                      ? JSON.stringify(selected.json, null, 2)
                      : selected.bodyText || (selected.bodyBytes > 0 ? '[binary content omitted]' : '[empty body]')}
                  </pre>
                </div>

                {selected.trace ? (
                  <p className="mono break-all rounded-xs bg-[#100f0f] border border-[#f0e3de]/10 p-2 text-[11px] text-[#a39d99]">
                    {truncate(selected.trace, 400)}
                  </p>
                ) : null}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
