// [fastify-proxy]: draft implementation v1
import { useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useConfigQuery, useMetricsQuery } from '../../admin/hooks';
import { sumSamples } from '../../admin/metrics';
import type { RouteView } from '../../admin/types';
import { PageHeader } from '../../components/layout/page';
import { Badge } from '../../components/ui/badge';
import { Drawer } from '../../components/ui/dialog';
import { EmptyState, ErrorState, SkeletonRows } from '../../components/data/states';
import { useDocumentTitle } from '../../app/layouts/root-layout';

function routeCounters(route: RouteView, samples: ReturnType<typeof useMetricsQuery>['data']) {
  if (!samples) return { requests: 0, rateLimited: 0, cacheHit: 0, cacheMiss: 0 };
  const forRoute = (sample: { labels: Record<string, string> }) => sample.labels.route === route.id;
  return {
    requests: sumSamples(samples, 'gateway_requests_total', forRoute),
    rateLimited: sumSamples(samples, 'gateway_rate_limited_total', forRoute),
    cacheHit: sumSamples(
      samples,
      'gateway_cache_events_total',
      (sample) => forRoute(sample) && sample.labels.result === 'HIT',
    ),
    cacheMiss: sumSamples(
      samples,
      'gateway_cache_events_total',
      (sample) => forRoute(sample) && sample.labels.result === 'MISS',
    ),
  };
}

export function RoutesPage() {
  useDocumentTitle('Routes · Gateway Console');
  const config = useConfigQuery();
  const metrics = useMetricsQuery();
  const [selected, setSelected] = useState<RouteView | null>(null);

  const routes = config.data?.routes ?? [];
  const counters = useMemo(
    () => new Map(routes.map((route) => [route.id, routeCounters(route, metrics.data)])),
    [routes, metrics.data],
  );

  if (config.isError && !config.data) {
    return (
      <ErrorState
        title="Config unavailable"
        message={config.error instanceof Error ? config.error.message : 'Could not load /admin/config'}
        onRetry={() => void config.refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="ROUTE DEFINITIONS"
        title="Routing Table & Endpoints"
        description="The parsed route table from the running gateway, with live counters from the latest metrics scrape."
      />

      {config.isLoading ? <SkeletonRows rows={5} /> : null}

      {routes.length === 0 && config.data ? <EmptyState title="No routes configured" /> : null}

      {routes.length > 0 ? (
        <div className="overflow-x-auto rounded-sm border border-[#f0e3de]/15 bg-[#141312] shadow-xl scroll-region">
          <table className="w-full min-w-[68rem] text-left text-xs">
            <caption className="sr-only">Configured routes with auth, limits, cache and live counters</caption>
            <thead className="bg-[#181615] text-[#a39d99] border-b border-[#f0e3de]/10 uppercase text-[11px] font-semibold tracking-wider">
              <tr>
                <th scope="col" className="px-4 py-3">Route ID & Prefix</th>
                <th scope="col" className="px-4 py-3">Target Upstream</th>
                <th scope="col" className="px-4 py-3">Allowed Methods</th>
                <th scope="col" className="px-4 py-3">Auth & Roles</th>
                <th scope="col" className="px-4 py-3">Rate Limit</th>
                <th scope="col" className="px-4 py-3">Edge Cache</th>
                <th scope="col" className="px-4 py-3">Lifetime Requests</th>
                <th scope="col" className="px-4 py-3">429 Rejections</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f0e3de]/10 text-[#f0e3de]">
              {routes.map((route) => {
                const counts = counters.get(route.id);
                return (
                  <tr key={route.id} className="hover:bg-[#191817] transition-colors">
                    <th scope="row" className="px-4 py-3 text-left font-normal">
                      <button
                        type="button"
                        onClick={() => setSelected(route)}
                        className="text-left text-white underline-offset-2 hover:underline cursor-pointer"
                      >
                        <span className="font-bold text-white text-xs">{route.id}</span>
                        <span className="mono mt-0.5 block text-xs text-[#a39d99]">{route.prefix}</span>
                      </button>
                    </th>
                    <td className="mono px-4 py-3 text-xs text-[#ff854d] font-semibold">{route.upstream}</td>
                    <td className="mono px-4 py-3 text-xs">
                      {route.methods.map((m) => (
                        <span key={m} className="mr-1 inline-block rounded-xs bg-[#181615] border border-[#f0e3de]/10 px-1.5 py-0.5 text-[10px] font-mono text-[#e2dedb]">
                          {m}
                        </span>
                      ))}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#e2dedb]">
                      <span className="font-semibold text-white">{route.auth}</span>
                      {route.roles ? <span className="text-[#a39d99] ml-1">({route.roles.join(', ')})</span> : ''}
                    </td>
                    <td className="num px-4 py-3 text-xs font-mono text-[#a39d99]">
                      {route.rateLimit ? (
                        <span className="text-[#e2dedb]">
                          {route.rateLimit.max} / {route.rateLimit.windowMs / 1_000}s ({route.rateLimit.key})
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {route.cache ? (
                        <Badge tone="info">{route.cache.ttlMs / 1_000}s TTL</Badge>
                      ) : (
                        <span className="text-[#a39d99]">—</span>
                      )}
                    </td>
                    <td className="num px-4 py-3 font-mono font-bold text-white text-xs">{counts?.requests ?? '—'}</td>
                    <td className="num px-4 py-3 font-mono text-xs">
                      {(counts?.rateLimited ?? 0) > 0 ? (
                        <span className="text-amber-400 font-bold">{counts?.rateLimited}</span>
                      ) : (
                        <span className="text-[#a39d99]">0</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      <p className="text-xs text-[#a39d99]">
        Counters are lifetime totals from the latest scrape. Cache invalidation and config changes live on the Cache and
        Config pages.
      </p>

      <Drawer
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title={selected ? `Route ${selected.id}` : 'Route'}
        description={selected ? `${selected.prefix} → ${selected.upstream}` : undefined}
      >
        {selected ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge tone={selected.auth === 'none' ? 'warn' : 'ok'}>auth: {selected.auth}</Badge>
              <Badge tone="neutral">{selected.methods.join(', ')}</Badge>
              {selected.cache ? <Badge tone="info">cache enabled</Badge> : null}
            </div>

            <pre className="mono overflow-auto rounded-xs border border-line-soft bg-panel p-3 text-[11px] text-ink">
              {JSON.stringify(selected, null, 2)}
            </pre>

            <Link to="/lab" search={{ method: 'GET', path: selected.prefix }} className="inline-block text-xs text-ink underline">
              Open this prefix in the Request Lab
            </Link>
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
