// [fastify-proxy]: draft implementation v1
import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Play, RotateCcw, Square, TriangleAlert } from 'lucide-react';
import { adminApi } from '../../admin/client';
import { useChaosQuery, useConfigQuery, useUpstreamsQuery } from '../../admin/hooks';
import { useConsoleStore } from '../../admin/store';
import type { ChaosTarget } from '../../admin/types';
import { announce } from '../../lib/announcer';
import { shortUrl } from '../../lib/format';
import { getLabToken } from '../../lab/send';
import { PageHeader, Section } from '../../components/layout/page';
import { Button } from '../../components/ui/button';
import { Select } from '../../components/ui/field';
import { RangeSlider } from '../../components/ui/slider';
import { ConfirmDialog } from '../../components/ui/dialog';
import { EmptyState, ErrorState } from '../../components/data/states';
import { CircuitStateDiagram } from '../../components/viz/circuit-diagram';
import { useDocumentTitle } from '../../app/layouts/root-layout';

interface TrafficResult {
  status: number;
  at: number;
}

export function ChaosPage() {
  useDocumentTitle('Chaos Lab · Gateway Console');
  const config = useConfigQuery();
  const chaos = useChaosQuery();
  const upstreams = useUpstreamsQuery();
  const pushToast = useConsoleStore((state) => state.pushToast);
  const transitions = useConsoleStore((state) => state.transitions);

  const targets = useMemo<ChaosTarget[]>(
    () => (chaos.data?.instances ?? []).filter((target) => target.chaos !== null && target.chaos !== undefined),
    [chaos.data],
  );
  const [selectedUrl, setSelectedUrl] = useState('');
  const current = targets.find((target) => target.url === selectedUrl) ?? targets[0];

  const [failRate, setFailRate] = useState(0);
  const [delayMs, setDelayMs] = useState(0);
  const [busy, setBusy] = useState(false);
  const [confirmDown, setConfirmDown] = useState(false);
  const [sawOpen, setSawOpen] = useState(false);

  const [trafficRate, setTrafficRate] = useState(5);
  const [trafficRunning, setTrafficRunning] = useState(false);
  const [trafficResults, setTrafficResults] = useState<TrafficResult[]>([]);
  const trafficTimer = useRef<number | null>(null);
  const trafficDeadline = useRef<number>(0);

  useEffect(() => {
    if (current && !selectedUrl) setSelectedUrl(current.url);
  }, [current, selectedUrl]);

  useEffect(() => {
    if (!current) return;
    setFailRate(Math.round((current.chaos?.failRate ?? 0) * 100));
    setDelayMs(current.chaos?.latencyMs ?? 0);
  }, [current?.url, current?.chaos?.failRate, current?.chaos?.latencyMs]);

  const instance = useMemo(() => {
    if (!upstreams.data || !current) return null;
    for (const upstream of Object.values(upstreams.data.upstreams)) {
      for (const candidate of upstream.instances) {
        if (candidate.url === current.url) return candidate;
      }
    }
    return null;
  }, [upstreams.data, current]);

  useEffect(() => {
    if (instance?.circuit === 'open') setSawOpen(true);
  }, [instance?.circuit]);

  useEffect(() => {
    return () => {
      if (trafficTimer.current !== null) window.clearInterval(trafficTimer.current);
    };
  }, []);

  const disabled = config.data ? !config.data.admin.demoMode : false;

  const apply = async (input: { failRate?: number; delayMs?: number; down?: boolean }) => {
    if (!current) return;
    setBusy(true);
    try {
      await adminApi.setChaos({ instance: current.url, ...input });
      await Promise.all([chaos.refetch(), upstreams.refetch()]);
      pushToast({
        tone: 'ok',
        title: `Chaos updated for ${shortUrl(current.url)}`,
        message: `${input.failRate !== undefined ? `fail ${Math.round(input.failRate * 100)}%` : ''}${
          input.delayMs !== undefined ? ` · delay ${input.delayMs} ms` : ''
        }${input.down !== undefined ? ` · down ${input.down}` : ''}`,
      });
      announce(`Chaos updated for ${shortUrl(current.url)}`);
    } catch (error) {
      pushToast({
        tone: 'bad',
        title: 'Chaos update failed',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    } finally {
      setBusy(false);
    }
  };

  const resetAll = async () => {
    setBusy(true);
    try {
      await Promise.all(
        targets.map((target) => adminApi.setChaos({ instance: target.url, failRate: 0, delayMs: 0, down: false })),
      );
      await Promise.all([chaos.refetch(), upstreams.refetch()]);
      setSawOpen(false);
      pushToast({ tone: 'ok', title: 'All chaos controls reset' });
    } catch (error) {
      pushToast({ tone: 'bad', title: 'Reset failed', message: error instanceof Error ? error.message : 'Unknown error' });
    } finally {
      setBusy(false);
    }
  };

  const stopTraffic = () => {
    if (trafficTimer.current !== null) {
      window.clearInterval(trafficTimer.current);
      trafficTimer.current = null;
    }
    setTrafficRunning(false);
    announce('Traffic generator stopped');
  };

  const startTraffic = async () => {
    if (trafficRunning) return;
    let token: string;
    try {
      token = await getLabToken('customer');
    } catch (error) {
      pushToast({
        tone: 'bad',
        title: 'Could not mint a lab token',
        message: error instanceof Error ? error.message : 'Auth service unavailable',
      });
      return;
    }

    setTrafficResults([]);
    setTrafficRunning(true);
    trafficDeadline.current = Date.now() + 60_000;
    announce(`Traffic generator started at ${trafficRate} requests per second`);

    trafficTimer.current = window.setInterval(() => {
      if (Date.now() > trafficDeadline.current) {
        stopTraffic();
        return;
      }
      void fetch('/whoami', { headers: { authorization: `Bearer ${token}` } })
        .then((response) => {
          setTrafficResults((previous) => [{ status: response.status, at: Date.now() }, ...previous].slice(0, 100));
          void response.body?.cancel();
        })
        .catch(() => {
          setTrafficResults((previous) => [{ status: 0, at: Date.now() }, ...previous].slice(0, 100));
        });
    }, Math.max(20, Math.round(1_000 / trafficRate)));
  };

  if (config.isLoading) {
    return <p className="text-sm text-ink-subtle">Loading demo controls…</p>;
  }

  if (disabled || chaos.data?.enabled === false) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="CHAOS & RESILIENCE TESTING"
          title="Chaos Lab"
          description="Break demo services on purpose and watch failover and breaker transitions."
        />
        <EmptyState
          icon={<TriangleAlert className="size-5" />}
          title="Chaos controls are disabled"
          body="Set admin.demoMode: true in the gateway config to expose /admin/chaos. This is only for demo environments."
        />
      </div>
    );
  }

  if (chaos.isError && !chaos.data) {
    return (
      <ErrorState
        title="Chaos controls unavailable"
        message={chaos.error instanceof Error ? chaos.error.message : 'Admin plane unavailable'}
        onRetry={() => void chaos.refetch()}
      />
    );
  }

  const openNow = instance?.circuit === 'open';
  const someUnhealthy = Object.values(upstreams.data?.upstreams ?? {}).some((upstream) =>
    upstream.instances.some((candidate) => candidate.health === 'unhealthy'),
  );

  if (targets.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="CHAOS & RESILIENCE TESTING" title="Chaos Lab" description="Demo-only controls." />
        <EmptyState
          icon={<TriangleAlert className="size-5" />}
          title="No demo instances found"
          body="The admin plane returned no chaos targets. Start the demo upstreams and confirm admin.demoMode is true."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="CHAOS & RESILIENCE TESTING"
        title="Chaos Resilience Lab"
        description="Demo-only controls. Each action names its target and requires a confirm before taking an instance down."
        actions={
          <Button variant="secondary" size="sm" onClick={() => void resetAll()} loading={busy}>
            <RotateCcw aria-hidden className="size-3.5" /> Reset all
          </Button>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[22rem_minmax(0,1fr)]">
        <div className="space-y-4">
          <Section title="Target" description="Chaos is applied by the gateway to a private instance.">
            <Select
              label="Demo instance"
              value={current?.url ?? ''}
              onChange={setSelectedUrl}
              options={targets.map((target) => ({
                value: target.url,
                label: `${target.upstream} · ${shortUrl(target.url)}`,
              }))}
            />
          </Section>

          <Section title="Failures and latency">
            <div className="space-y-5">
              <RangeSlider
                label="Fail rate"
                value={failRate}
                onChange={setFailRate}
                min={0}
                max={100}
                unit="%"
                format={(value) => `${value}%`}
              />
              <RangeSlider
                label="Added latency"
                value={delayMs}
                onChange={setDelayMs}
                min={0}
                max={5_000}
                step={50}
                unit="ms"
                format={(value) => `${value} ms`}
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  loading={busy}
                  onClick={() => void apply({ failRate: failRate / 100, delayMs })}
                >
                  Apply to {current ? shortUrl(current.url) : 'instance'}
                </Button>
                <Button variant="secondary" size="sm" loading={busy} onClick={() => setConfirmDown(true)}>
                  Take down
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={busy}
                  onClick={() => void apply({ down: false, failRate: 0, delayMs: 0 })}
                >
                  Restore
                </Button>
              </div>
              <p className="text-xs text-ink-subtle">
                Applying fail rate 100% is the fastest way to open the breaker. Clearing it lets the half-open probes
                close it again.
              </p>
            </div>
          </Section>

          <Section title="Traffic generator" description="Feeds the breaker without a manual request loop.">
            <div className="space-y-3">
              <RangeSlider
                label="Requests per second"
                value={trafficRate}
                onChange={setTrafficRate}
                min={1}
                max={50}
                unit="/s"
                disabled={trafficRunning}
                format={(value) => `${value}/s`}
              />
              <div className="flex gap-2">
                {trafficRunning ? (
                  <Button size="sm" variant="danger" onClick={stopTraffic}>
                    <Square aria-hidden className="size-3.5" /> Stop
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => void startTraffic()}>
                    <Play aria-hidden className="size-3.5" /> Start traffic
                  </Button>
                )}
              </div>
              <p className="text-xs text-ink-subtle">
                Auto-stops after 60 seconds. Hits the uncached GET /whoami as a lab customer, so every tick reaches the
                users upstream and feeds the breaker.
              </p>
            </div>
          </Section>
        </div>

        <div className="space-y-4">
          <Section
            title="Circuit breaker"
            description={current ? `${current.upstream} · ${shortUrl(current.url)}` : 'Select an instance'}
          >
            <CircuitStateDiagram current={instance?.circuit ?? null} transitions={transitions} instance={current?.url ?? null} />
          </Section>

          <Section title="Outcome strip" description="Last 100 generated requests, newest first.">
            {trafficResults.length === 0 ? (
              <p className="text-xs text-ink-subtle">Start traffic to record outcomes.</p>
            ) : (
              <>
                <div className="flex flex-wrap gap-1" aria-hidden>
                  {trafficResults.slice(0, 100).map((result, index) => (
                    <span
                      key={`${result.at}-${index}`}
                      className={`num flex h-6 min-w-8 items-center justify-center rounded-xs border px-1 text-[10px] font-medium ${
                        result.status === 0
                          ? 'border-bad/40 bg-bad-bg text-bad'
                          : result.status < 300
                            ? 'border-ok/30 bg-ok-bg text-ok'
                            : result.status < 500
                              ? 'border-warn/30 bg-warn-bg text-warn'
                              : 'border-bad/40 bg-bad-bg text-bad'
                      }`}
                    >
                      {result.status || 'ERR'}
                    </span>
                  ))}
                </div>
                <p className="mt-2 text-xs text-ink-subtle">
                  Counts:{' '}
                  {Object.entries(
                    trafficResults.reduce<Record<string, number>>((accumulator, result) => {
                      const key = result.status ? String(result.status) : 'ERR';
                      accumulator[key] = (accumulator[key] ?? 0) + 1;
                      return accumulator;
                    }, {}),
                  )
                    .map(([status, count]) => `${count}×${status}`)
                    .join(', ')}
                </p>
              </>
            )}
          </Section>

          <Section title="Guided demo" description="Each step checks the observed state, not a canned animation.">
            <ol className="space-y-2">
              <li className="rounded-xs border border-line-soft p-3 text-sm">
                <p className="font-medium text-ink">1. Take down one replica</p>
                <p className="text-xs text-ink-subtle">Expect requests to keep succeeding and /health to report degraded.</p>
                <p className="mt-1 text-xs">{someUnhealthy ? '✓ Observed: an instance is unhealthy.' : 'Waiting…'}</p>
              </li>
              <li className="rounded-xs border border-line-soft p-3 text-sm">
                <p className="font-medium text-ink">2. Set fail rate to 100%</p>
                <p className="text-xs text-ink-subtle">Expect the circuit to open after the failure threshold.</p>
                <p className="mt-1 text-xs">{openNow ? '✓ Observed: the circuit is open.' : sawOpen ? 'Seen earlier; currently recovering.' : 'Waiting…'}</p>
              </li>
              <li className="rounded-xs border border-line-soft p-3 text-sm">
                <p className="font-medium text-ink">3. Clear the chaos</p>
                <p className="text-xs text-ink-subtle">Expect half-open probes, then closed.</p>
                <p className="mt-1 text-xs">
                  {sawOpen && instance?.circuit === 'closed' ? '✓ Observed: recovered to closed.' : 'Waiting…'}
                </p>
              </li>
            </ol>
          </Section>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDown}
        onOpenChange={setConfirmDown}
        title={`Take down ${current ? shortUrl(current.url) : 'instance'}?`}
        description="The demo service will return 503 until you press Restore. The gateway should fail over to another instance or open the breaker."
        confirmLabel="Take down instance"
        tone="danger"
        onConfirm={() => {
          setConfirmDown(false);
          void apply({ down: true });
        }}
      />

      {busy ? (
        <p className="flex items-center gap-2 text-xs text-ink-subtle">
          <Activity aria-hidden className="size-3.5 animate-pulse" /> Applying chaos change…
        </p>
      ) : null}
    </div>
  );
}
