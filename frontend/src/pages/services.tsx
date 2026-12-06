import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, CircleSlash, HelpCircle, Server, Wrench, X } from 'lucide-react';
import { adminApi } from '../admin/client';
import { useChaosQuery, useConfigQuery, useUpstreamsQuery } from '../admin/hooks';
import { useConsoleStore } from '../admin/store';
import type { ChaosTarget, InstanceSnapshot, UpstreamSnapshot } from '../admin/types';
import { Badge, type Tone } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardHeader, PageHeader } from '../components/ui/card';

const STATUS_COPY: Record<UpstreamSnapshot['status'], { label: string; tone: Tone; note: string }> = {
  ok: { label: 'All good', tone: 'ok', note: 'Every instance answers its health check.' },
  degraded: { label: 'Degraded', tone: 'warn', note: 'At least one instance is not answering. Others can still serve.' },
  down: { label: 'Down', tone: 'bad', note: 'No instance can serve this route right now.' },
};

const CIRCUIT_COPY: Record<string, { label: string; tone: Tone; note: string }> = {
  closed: { label: 'Traffic allowed', tone: 'ok', note: 'The circuit is closed, so requests are sent here.' },
  open: { label: 'Circuit open', tone: 'bad', note: 'Too many failures. Requests skip this instance until it cools down.' },
  half_open: { label: 'Testing recovery', tone: 'warn', note: 'A few probe requests are being let through to check it.' },
};

function instanceChaos(chaos: { failRate?: number; latencyMs?: number; down?: boolean } | null | undefined): string | null {
  if (!chaos) return null;
  const parts: string[] = [];
  if (chaos.down) parts.push('taken down');
  if (chaos.failRate && chaos.failRate > 0) parts.push(`failing ${Math.round(chaos.failRate * 100)}% of requests`);
  if (chaos.latencyMs && chaos.latencyMs > 0) parts.push(`adding ${chaos.latencyMs} ms of delay`);
  return parts.length > 0 ? parts.join(' · ') : null;
}

export function ServicesPage() {
  const upstreams = useUpstreamsQuery();
  const config = useConfigQuery();
  const chaos = useChaosQuery();
  const queryClient = useQueryClient();
  const pushToast = useConsoleStore((state) => state.pushToast);
  const [busy, setBusy] = useState<string | null>(null);

  const chaosEnabled = chaos.data?.enabled ?? false;
  const chaosByUrl = new Map<string, ChaosTarget>((chaos.data?.instances ?? []).map((target) => [target.url, target]));

  const applyChaos = async (url: string, body: { failRate?: number; delayMs?: number; down?: boolean }, message: string) => {
    setBusy(url);
    try {
      await adminApi.setChaos({ instance: url, ...body });
      pushToast({ tone: 'ok', title: message });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'chaos'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'upstreams'] }),
      ]);
    } catch (error) {
      pushToast({
        tone: 'bad',
        title: 'Could not change that instance',
        message: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(null);
    }
  };

  const entries = Object.values(upstreams.data?.upstreams ?? {});

  return (
    <div className="space-y-6">
      <PageHeader
        title="Services"
        description={
          <>
            The backends the gateway forwards to. Health and circuit state come from{' '}
            <code className="mono">/admin/upstreams</code> and refresh every 2 seconds. In the demo setup you can break
            an instance here and watch the gateway route around it.
          </>
        }
        action={
          <Button
            variant="secondary"
            size="sm"
            loading={upstreams.isFetching}
            onClick={() => void upstreams.refetch()}
          >
            Refresh
          </Button>
        }
      />

      <Card className="border-brand/15 bg-brand-soft/40">
        <p className="max-w-4xl text-sm leading-relaxed text-ink-soft">
          <strong className="font-semibold text-ink">What a circuit breaker does:</strong> when an instance keeps
          failing, the gateway stops sending it traffic for a while (“circuit open”) instead of making every request
          wait for a timeout. After a cool-down it lets a few requests through to test the water (“half-open”), then
          returns to normal when the instance recovers.
        </p>
      </Card>

      {entries.length === 0 ? (
        <Card className="flex flex-col items-center justify-center py-12 text-center">
          <Server aria-hidden className="size-8 text-ink-faint" />
          <h2 className="mt-3 text-lg font-semibold text-ink">
            {upstreams.error ? 'Cannot read the service list' : 'Loading services…'}
          </h2>
          <p className="mt-1 max-w-md text-sm text-ink-soft">
            {upstreams.error
              ? 'The gateway did not answer /admin/upstreams. Check that it is running and that the admin token is right.'
              : 'Waiting for the gateway to report its upstreams.'}
          </p>
        </Card>
      ) : null}

      {entries.map((upstream) => (
        <UpstreamCard
          key={upstream.name}
          upstream={upstream}
          strategy={config.data?.upstreams[upstream.name]?.strategy ?? null}
          chaosByUrl={chaosByUrl}
          chaosEnabled={chaosEnabled}
          busy={busy}
          onApply={applyChaos}
        />
      ))}

      {entries.length > 0 ? (
        <p className="text-sm text-ink-faint">
          Each gateway process keeps its own breaker state; rate limits and the cache are shared through Redis. Breaking
          a service here only works when <code className="mono">admin.demoMode</code> is on.
        </p>
      ) : null}
    </div>
  );
}

function UpstreamCard({
  upstream,
  strategy,
  chaosByUrl,
  chaosEnabled,
  busy,
  onApply,
}: {
  upstream: UpstreamSnapshot;
  strategy: string | null;
  chaosByUrl: Map<string, ChaosTarget>;
  chaosEnabled: boolean;
  busy: string | null;
  onApply: (url: string, body: { failRate?: number; delayMs?: number; down?: boolean }, message: string) => Promise<void>;
}) {
  const status = STATUS_COPY[upstream.status] ?? STATUS_COPY.ok;
  const healthy = upstream.instances.filter((instance) => instance.health === 'healthy').length;

  return (
    <Card>
      <CardHeader
        title={upstream.name}
        description={
          <>
            {upstream.instances.length} instance{upstream.instances.length === 1 ? '' : 's'} · {healthy} healthy
            {strategy ? ` · ${strategy.replace(/_/g, ' ')}` : ''} · {status.note}
          </>
        }
        action={<Badge tone={status.tone}>{status.label}</Badge>}
      />
      <ul className="space-y-2">
        {upstream.instances.map((instance) => (
          <InstanceRow
            key={instance.url}
            instance={instance}
            chaos={chaosByUrl.get(instance.url)?.chaos ?? null}
            chaosEnabled={chaosEnabled}
            busy={busy === instance.url}
            onApply={onApply}
          />
        ))}
      </ul>
    </Card>
  );
}

function InstanceRow({
  instance,
  chaos,
  chaosEnabled,
  busy,
  onApply,
}: {
  instance: InstanceSnapshot;
  chaos: ChaosTarget['chaos'];
  chaosEnabled: boolean;
  busy: boolean;
  onApply: (url: string, body: { failRate?: number; delayMs?: number; down?: boolean }, message: string) => Promise<void>;
}) {
  const [confirmDown, setConfirmDown] = useState(false);
  const circuit = CIRCUIT_COPY[instance.circuit] ?? {
    label: instance.circuit,
    tone: 'neutral' as Tone,
    note: '',
  };
  const activeChaos = instanceChaos(chaos);
  const name = instance.url.replace(/^https?:\/\//, '');

  const health: { label: string; tone: Tone; Icon: typeof Check } =
    instance.health === 'healthy'
      ? { label: 'Healthy', tone: 'ok', Icon: Check }
      : instance.health === 'unhealthy'
        ? { label: 'Not responding', tone: 'bad', Icon: X }
        : { label: 'Unknown', tone: 'neutral', Icon: HelpCircle };

  return (
    <li className="rounded-xl border border-line bg-card-raised p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mono font-medium text-ink">{name}</span>
        <Badge tone={health.tone}>
          <health.Icon aria-hidden className="size-3.5" />
          {health.label}
        </Badge>
        <Badge tone={circuit.tone}>{circuit.label}</Badge>
        {instance.inflight > 0 ? <Badge tone="neutral">{instance.inflight} in flight</Badge> : null}
        {activeChaos ? (
          <Badge tone="warn">
            <Wrench aria-hidden className="size-3.5" />
            Broken on purpose: {activeChaos}
          </Badge>
        ) : null}
      </div>

      {circuit.note ? <p className="mt-1 text-sm text-ink-soft">{circuit.note}</p> : null}
      {instance.lastError ? (
        <p className="mt-1 text-sm text-bad">Last error: {instance.lastError}</p>
      ) : null}

      {chaosEnabled ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => void onApply(instance.url, { failRate: 1, down: false }, `${name} now fails every request`)}
          >
            Make it fail
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => void onApply(instance.url, { delayMs: 2_000 }, `${name} now answers 2 s slower`)}
          >
            Make it slow (2 s)
          </Button>
          {confirmDown ? (
            <>
              <span className="text-sm text-ink-soft">Stop {name} from serving traffic?</span>
              <Button
                variant="danger"
                size="sm"
                loading={busy}
                onClick={() => {
                  void onApply(instance.url, { down: true }, `${name} taken down`).then(() => setConfirmDown(false));
                }}
              >
                Yes, take it down
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmDown(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => setConfirmDown(true)}>
              <CircleSlash aria-hidden className="size-4" />
              Take it down
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() =>
              void onApply(
                instance.url,
                { failRate: 0, delayMs: 0, down: false },
                `${name} restored to normal`,
              )
            }
          >
            <AlertTriangle aria-hidden className="size-4" />
            Restore
          </Button>
        </div>
      ) : null}
    </li>
  );
}
