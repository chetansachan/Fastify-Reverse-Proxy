// [fastify-proxy]: draft implementation v2
import { useMemo } from 'react';
import { Link } from '@tanstack/react-router';
import { Activity, ArrowRight, RefreshCw } from 'lucide-react';
import { useHealthQuery, useMetricsHistory, useUpstreamsQuery } from '../../admin/hooks';
import { useConsoleStore } from '../../admin/store';
import { formatAge, formatClock, formatMs, formatPercent, formatRate, shortUrl } from '../../lib/format';
import { PageHeader, Section } from '../../components/layout/page';
import { StatTile } from '../../components/data/stat-tile';
import { StatusBadge, ToneDot } from '../../components/data/status';
import { TopologyGraph } from '../../components/viz/topology-graph';
import { Drawer } from '../../components/ui/dialog';
import { InstanceDetails } from '../../components/data/instance-details';
import { ErrorState } from '../../components/data/states';
import { LinkStateNote } from '../../components/nav/link-status';
import { useDocumentTitle } from '../../app/layouts/root-layout';

export function OverviewPage() {
  useDocumentTitle('Overview · Gateway Console');
  const upstreams = useUpstreamsQuery();
  const health = useHealthQuery();
  const metrics = useMetricsHistory();
  const selected = useConsoleStore((state) => state.selectedInstance);
  const selectInstance = useConsoleStore((state) => state.selectInstance);
  const transitions = useConsoleStore((state) => state.transitions);

  const snapshot = upstreams.data ?? null;
  const latest = metrics.latest?.derived ?? null;
  const metricsAge = metrics.query.dataUpdatedAt ? Date.now() - metrics.query.dataUpdatedAt : null;
  const metricsStale = metricsAge !== null && metricsAge > 15_000;

  const found = useMemo(() => {
    if (!snapshot || !selected) return null;
    for (const upstream of Object.values(snapshot.upstreams)) {
      for (const instance of upstream.instances) {
        if (instance.url === selected) return { upstream: upstream.name, instance };
      }
    }
    return null;
  }, [snapshot, selected]);

  if (upstreams.isError && !snapshot) {
    return (
      <ErrorState
        message={upstreams.error instanceof Error ? upstreams.error.message : 'Admin plane unavailable'}
        onRetry={() => void upstreams.refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="LIVE OPERATIONS"
        title="Live Operations"
        description="Real gateway state: every instance, breaker and counter is read from the admin plane. Nothing on this page is mocked."
        actions={
          <button
            type="button"
            onClick={() => void upstreams.refetch()}
            className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-[#f0e3de]/20 bg-[#141312] px-3.5 text-xs font-semibold text-[#f0e3de] hover:bg-[#181615] hover:border-[#ff5e1f]/50 hover:text-white transition-all cursor-pointer focus-visible:outline-[#ff5e1f]"
          >
            <RefreshCw aria-hidden className="size-3.5 text-[#ff5e1f]" /> Refresh
          </button>
        }
      />

      {snapshot && snapshot.status !== 'ok' ? (
        <div className="flex flex-wrap items-center gap-2 rounded-sm border border-amber-500/30 bg-amber-950/20 px-4 py-3 text-xs text-amber-300">
          <Activity aria-hidden className="size-4 text-amber-400" />
          <strong className="font-semibold text-white">Gateway degraded:</strong>
          <span>
            {Object.values(snapshot.upstreams)
              .filter((upstream) => upstream.status !== 'ok')
              .map((upstream) => `${upstream.name} (${upstream.status})`)
              .join(', ')}
          </span>
          <Link to="/ops/upstreams" className="text-[#ff5e1f] font-semibold underline hover:text-[#ff7740] ml-2">
            Inspect upstreams →
          </Link>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <StatTile
          label="Requests"
          value={formatRate(latest?.requestsPerSecond)}
          hint="all routes, last scrape window"
          stale={metricsStale}
        />
        <StatTile
          label="5xx errors"
          value={formatRate(latest?.errorsPerSecond)}
          tone={(latest?.errorsPerSecond ?? 0) > 0 ? 'bad' : 'neutral'}
          hint="gateway + upstream"
          stale={metricsStale}
        />
        <StatTile
          label="p95 latency"
          value={formatMs(latest?.p95Ms)}
          hint="estimated from buckets"
          stale={metricsStale}
        />
        <StatTile
          label="Cache hit ratio"
          value={formatPercent(latest?.cache.hitRatio)}
          hint={`${latest?.cache.hit ?? 0} HIT · ${latest?.cache.miss ?? 0} MISS`}
          stale={metricsStale}
        />
        <StatTile
          label="Rate limited"
          value={formatRate(latest?.rateLimitedPerSecond)}
          hint="both limiter tiers"
          stale={metricsStale}
        />
        <StatTile
          label="Load shed"
          value={formatRate(latest?.shedPerSecond)}
          hint="under-pressure + no instance"
          stale={metricsStale}
        />
      </div>

      <p className="text-xs text-ink-subtle">
        {metrics.query.dataUpdatedAt
          ? `Metrics updated ${formatAge(metrics.query.dataUpdatedAt)}.`
          : 'Waiting for the first metrics scrape.'}{' '}
        {metricsStale ? 'Showing stale data.' : null} Percentiles are estimated from histogram buckets.
      </p>

      {metrics.query.isError && !metrics.query.data ? (
        <div className="rounded-sm border border-warn/40 bg-warn-bg px-4 py-3 text-xs text-warn">
          Metrics are unavailable: {metrics.query.error instanceof Error ? metrics.query.error.message : 'unknown error'}.
          The topology below still reflects /admin/upstreams.
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Section
          title="Topology"
          description="Clients → gateway → upstream instances, with Redis attached to the gateway."
        >
          <TopologyGraph
            snapshot={snapshot}
            selected={selected}
            onSelect={selectInstance}
            requestsPerSecond={latest?.requestsPerSecond ?? null}
            redisStatus={health.data?.redis ?? null}
          />
        </Section>

        <div className="space-y-4">
          <div className="rounded-sm border border-[#f0e3de]/15 bg-[#141312] p-4.5 shadow-xl">
            <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-3">Gateway Node</h3>
            <dl className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 border-b border-[#f0e3de]/10 pb-1.5">
                <dt className="text-[#a39d99]">Health</dt>
                <dd>{health.data ? <StatusBadge status={health.data.status} /> : '—'}</dd>
              </div>
              <div className="flex items-center justify-between gap-2 border-b border-[#f0e3de]/10 pb-1.5">
                <dt className="text-[#a39d99]">Redis</dt>
                <dd className="flex items-center gap-1.5 text-white font-medium">
                  <ToneDot tone={health.data?.redis === 'ok' ? 'ok' : 'bad'} />
                  {health.data?.redis ?? 'unknown'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2 border-b border-[#f0e3de]/10 pb-1.5">
                <dt className="text-[#a39d99]">Uptime</dt>
                <dd className="num font-mono text-white">{health.data ? `${Math.floor(health.data.uptimeSec / 60)}m` : '—'}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#a39d99]">Instances</dt>
                <dd className="num font-mono font-bold text-emerald-400">
                  {snapshot
                    ? Object.values(snapshot.upstreams).reduce((sum, upstream) => sum + upstream.instances.length, 0)
                    : '—'}
                </dd>
              </div>
            </dl>
            <div className="mt-3 pt-3 border-t border-[#f0e3de]/10">
              <LinkStateNote />
            </div>
          </div>

          <div className="rounded-sm border border-[#f0e3de]/15 bg-[#141312] p-4.5 shadow-xl">
            <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-2">Recent Transitions</h3>
            <p className="text-[11px] text-[#a39d99] mb-3">Health & breaker state changes.</p>
            {transitions.length === 0 ? (
              <p className="text-xs text-[#a39d99] italic">No transitions observed yet.</p>
            ) : (
              <ol className="space-y-1.5">
                {transitions.slice(0, 8).map((transition) => (
                  <li key={transition.id} className="text-xs text-[#e2dedb] font-mono">
                    <span className="text-[#a39d99]">{formatClock(transition.at)}</span> {transition.upstream}{' '}
                    {shortUrl(transition.instance)} {transition.kind} {transition.from} → {transition.to}
                  </li>
                ))}
              </ol>
            )}
          </div>

          <Link
            to="/ops/logs"
            className="flex items-center justify-between rounded-sm border border-[#f0e3de]/15 bg-[#141312] px-4 py-3 text-xs font-semibold text-white hover:border-[#ff5e1f]/50 hover:bg-[#181615] transition-all shadow-md"
          >
            Open live request log
            <ArrowRight aria-hidden className="size-4 text-[#ff5e1f]" />
          </Link>
        </div>
      </div>

      <Drawer
        open={Boolean(found)}
        onOpenChange={(open) => {
          if (!open) selectInstance(null);
        }}
        title={found ? shortUrl(found.instance.url) : 'Instance'}
        description={found ? `${found.upstream} · live breaker and probe state` : undefined}
      >
        {found ? <InstanceDetails upstreamName={found.upstream} instance={found.instance} /> : null}
      </Drawer>
    </div>
  );
}
