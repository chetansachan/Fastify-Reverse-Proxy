// [fastify-proxy]: draft implementation v1
import { useMemo } from 'react';
import { Database, Server, ShieldCheck, AlertCircle, RefreshCw } from 'lucide-react';
import { useUpstreamsQuery } from '../../admin/hooks';
import { useConsoleStore } from '../../admin/store';
import { formatAge, shortUrl } from '../../lib/format';
import { PageHeader } from '../../components/layout/page';
import { CircuitStatus, HealthStatus, UpstreamStatus } from '../../components/data/status';
import { Drawer } from '../../components/ui/dialog';
import { InstanceDetails } from '../../components/data/instance-details';
import { ErrorState, SkeletonRows } from '../../components/data/states';
import { useDocumentTitle } from '../../app/layouts/root-layout';
import { StatTile } from '../../components/data/stat-tile';

export function UpstreamsPage() {
  useDocumentTitle('Upstreams · Gateway Console');
  const upstreams = useUpstreamsQuery();
  const selected = useConsoleStore((state) => state.selectedInstance);
  const selectInstance = useConsoleStore((state) => state.selectInstance);

  const rows = useMemo(
    () =>
      Object.values(upstreams.data?.upstreams ?? {}).flatMap((upstream) =>
        upstream.instances.map((instance) => ({ upstream, instance })),
      ),
    [upstreams.data],
  );

  const found = rows.find((row) => row.instance.url === selected) ?? null;

  const healthyCount = rows.filter((r) => r.instance.health === 'healthy').length;
  const unhealthyCount = rows.filter((r) => r.instance.health === 'unhealthy').length;
  const closedCircuits = rows.filter((r) => r.instance.circuit === 'closed').length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="HEALTH & TOPOLOGY"
        title="Upstream Services"
        description="Every upstream instance maintains active health-check probes and an autonomous circuit breaker. Both must pass before the gateway will forward traffic."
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

      {/* Summary Metrics */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Total Instances" value={String(rows.length)} hint="Across all upstreams" />
        <StatTile
          label="Healthy Instances"
          value={String(healthyCount)}
          tone={healthyCount > 0 ? 'ok' : 'neutral'}
          hint="Active 200 OK probes"
        />
        <StatTile
          label="Unhealthy Instances"
          value={String(unhealthyCount)}
          tone={unhealthyCount > 0 ? 'bad' : 'neutral'}
          hint="Removed from routing"
        />
        <StatTile
          label="Circuits Closed"
          value={`${closedCircuits}/${rows.length}`}
          tone={closedCircuits === rows.length ? 'ok' : 'warn'}
          hint="Allowing live traffic"
        />
      </div>

      {upstreams.isLoading ? <SkeletonRows rows={6} /> : null}

      {upstreams.isError && !upstreams.data ? (
        <ErrorState
          message={upstreams.error instanceof Error ? upstreams.error.message : 'Admin plane unavailable'}
          onRetry={() => void upstreams.refetch()}
        />
      ) : null}

      {rows.length > 0 ? (
        <div className="overflow-x-auto rounded-sm border border-[#f0e3de]/15 bg-[#141312] shadow-xl scroll-region">
          <table className="w-full min-w-[54rem] text-left text-xs">
            <caption className="sr-only">Upstream instances with health, circuit, in-flight requests and last probe</caption>
            <thead className="bg-[#181615] text-[#a39d99] border-b border-[#f0e3de]/10 uppercase text-[11px] font-semibold tracking-wider">
              <tr>
                <th scope="col" className="px-4 py-3">Upstream</th>
                <th scope="col" className="px-4 py-3">Instance Target</th>
                <th scope="col" className="px-4 py-3">Health Status</th>
                <th scope="col" className="px-4 py-3">Circuit State</th>
                <th scope="col" className="px-4 py-3">Inflight</th>
                <th scope="col" className="px-4 py-3">Last Probe</th>
                <th scope="col" className="px-4 py-3">Last Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f0e3de]/10 text-[#f0e3de]">
              {rows.map(({ upstream, instance }) => (
                <tr key={`${upstream.name}:${instance.url}`} className="hover:bg-[#191817] transition-colors">
                  <th scope="row" className="px-4 py-3 font-semibold text-white">
                    <div className="flex items-center gap-2">
                      <Database aria-hidden className="size-3.5 text-[#ff5e1f]" />
                      <span>{upstream.name}</span>
                    </div>
                    <div className="mt-1">
                      <UpstreamStatus status={upstream.status} />
                    </div>
                  </th>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => selectInstance(instance.url)}
                      className="mono font-mono text-xs font-bold text-white hover:text-[#ff5e1f] transition-colors underline-offset-2 hover:underline cursor-pointer"
                    >
                      {shortUrl(instance.url)}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <HealthStatus health={instance.health} />
                  </td>
                  <td className="px-4 py-3">
                    <CircuitStatus circuit={instance.circuit} />
                  </td>
                  <td className="num px-4 py-3 font-mono font-bold text-white">{instance.inflight}</td>
                  <td className="num px-4 py-3 font-mono text-[#a39d99]">
                    {instance.lastCheckMs === null ? '—' : `${Math.round(instance.lastCheckMs)} ms`}
                  </td>
                  <td className="mono max-w-56 truncate px-4 py-3 text-[11px]" title={instance.lastError ?? ''}>
                    {instance.lastError ? (
                      <span className="font-mono text-red-400 bg-red-950/30 px-1.5 py-0.5 rounded-xs border border-red-500/20">
                        {instance.lastError}
                      </span>
                    ) : (
                      <span className="text-[#a39d99]">None</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {upstreams.data && rows.length === 0 ? (
        <p className="text-sm text-[#a39d99]">No upstream instances are configured in gateway.yaml.</p>
      ) : null}

      <p className="text-xs text-[#a39d99]">
        Health probes run actively every 2 seconds. Breakers trigger automatically on consecutive 5xx errors.
        {upstreams.dataUpdatedAt ? ` Last polled ${formatAge(upstreams.dataUpdatedAt)}.` : ''}
      </p>

      <Drawer
        open={Boolean(found)}
        onOpenChange={(open) => {
          if (!open) selectInstance(null);
        }}
        title={found ? shortUrl(found.instance.url) : 'Instance Details'}
        description={found ? `${found.upstream.name} · live breaker and probe state` : undefined}
      >
        {found ? <InstanceDetails upstreamName={found.upstream.name} instance={found.instance} /> : null}
      </Drawer>
    </div>
  );
}
