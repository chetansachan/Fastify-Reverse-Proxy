// [fastify-proxy]: draft implementation v1
import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { adminApi } from '../../admin/client';
import { useConfigQuery, useMetricsQuery } from '../../admin/hooks';
import { sumSamples } from '../../admin/metrics';
import { useConsoleStore } from '../../admin/store';
import type { RouteView } from '../../admin/types';
import { announce } from '../../lib/announcer';
import { formatPercent } from '../../lib/format';
import { PageHeader } from '../../components/layout/page';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { ConfirmDialog } from '../../components/ui/dialog';
import { EmptyState, ErrorState, SkeletonRows } from '../../components/data/states';
import { useDocumentTitle } from '../../app/layouts/root-layout';

interface CacheCounters {
  hit: number;
  miss: number;
  bypass: number;
  stale: number;
}

function countersFor(routeId: string, samples: ReturnType<typeof useMetricsQuery>['data']): CacheCounters {
  if (!samples) return { hit: 0, miss: 0, bypass: 0, stale: 0 };
  const forRoute = (sample: { labels: Record<string, string> }) => sample.labels.route === routeId;
  return {
    hit: sumSamples(samples, 'gateway_cache_events_total', (sample) => forRoute(sample) && sample.labels.result === 'HIT'),
    miss: sumSamples(samples, 'gateway_cache_events_total', (sample) => forRoute(sample) && sample.labels.result === 'MISS'),
    bypass: sumSamples(
      samples,
      'gateway_cache_events_total',
      (sample) => forRoute(sample) && sample.labels.result === 'BYPASS',
    ),
    stale: sumSamples(samples, 'gateway_cache_events_total', (sample) => forRoute(sample) && sample.labels.result === 'STALE'),
  };
}

export function CachePage() {
  useDocumentTitle('Cache · Gateway Console');
  const config = useConfigQuery();
  const metrics = useMetricsQuery();
  const queryClient = useQueryClient();
  const pushToast = useConsoleStore((state) => state.pushToast);
  const [confirmRoute, setConfirmRoute] = useState<RouteView | null>(null);
  const [invalidating, setInvalidating] = useState(false);

  const cachedRoutes = useMemo(() => (config.data?.routes ?? []).filter((route) => route.cache), [config.data]);
  const counters = useMemo(
    () => new Map(cachedRoutes.map((route) => [route.id, countersFor(route.id, metrics.data)])),
    [cachedRoutes, metrics.data],
  );

  if (config.isError && !config.data) {
    return (
      <ErrorState
        title="Cache configuration unavailable"
        message={config.error instanceof Error ? config.error.message : 'Could not load /admin/config'}
        onRetry={() => void config.refetch()}
      />
    );
  }

  const invalidate = async (route: RouteView) => {
    setInvalidating(true);
    try {
      const result = await adminApi.invalidateCache(route.id);
      pushToast({ tone: 'ok', title: `Cache invalidated for ${route.id}`, message: `Version ${result.version}` });
      announce(`Cache invalidated for ${route.id}`);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'metrics'] });
      setConfirmRoute(null);
    } catch (error) {
      pushToast({
        tone: 'bad',
        title: 'Cache invalidation failed',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    } finally {
      setInvalidating(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="CACHE STORAGE & PURGE"
        title="Edge Cache Management"
        description="Per-route cache outcomes and version counters. Cache entries are per-user data, so this console never lists or reads their bodies."
      />

      {config.isLoading ? <SkeletonRows rows={4} /> : null}

      {cachedRoutes.length === 0 && config.data ? (
        <EmptyState title="No cached routes" body="Add a cache block to a route in gateway.yaml to see it here." />
      ) : null}

      {cachedRoutes.length > 0 ? (
        <div className="overflow-x-auto rounded-sm border border-[#f0e3de]/15 bg-[#141312] shadow-xl scroll-region">
          <table className="w-full min-w-[56rem] text-left text-xs">
            <caption className="sr-only">Cache configuration and outcomes per route</caption>
            <thead className="bg-[#181615] text-[#a39d99] border-b border-[#f0e3de]/10 uppercase text-[11px] font-semibold tracking-wider">
              <tr>
                <th scope="col" className="px-4 py-3">Route ID</th>
                <th scope="col" className="px-4 py-3">TTL / Stale-If-Error</th>
                <th scope="col" className="px-4 py-3">Vary Headers</th>
                <th scope="col" className="px-4 py-3">HIT</th>
                <th scope="col" className="px-4 py-3">MISS</th>
                <th scope="col" className="px-4 py-3">BYPASS</th>
                <th scope="col" className="px-4 py-3">STALE</th>
                <th scope="col" className="px-4 py-3">Hit Ratio</th>
                <th scope="col" className="px-4 py-3 text-right">Purge Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f0e3de]/10 text-[#f0e3de]">
              {cachedRoutes.map((route) => {
                const counts = counters.get(route.id) ?? { hit: 0, miss: 0, bypass: 0, stale: 0 };
                const lookups = counts.hit + counts.miss + counts.stale;
                return (
                  <tr key={route.id} className="hover:bg-[#191817] transition-colors">
                    <th scope="row" className="px-4 py-3 text-left font-normal">
                      <span className="font-bold text-white text-xs">{route.id}</span>
                      <span className="mono mt-0.5 block text-xs text-[#a39d99]">{route.prefix}</span>
                    </th>
                    <td className="num px-4 py-3 text-xs font-mono text-[#e2dedb]">
                      {route.cache ? `${route.cache.ttlMs / 1_000}s / ${route.cache.staleIfErrorMs / 1_000}s` : '—'}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {route.cache?.vary.map((value) => (
                        <span key={value} className="mr-1 inline-block rounded-xs bg-[#181615] border border-[#f0e3de]/10 px-1.5 py-0.5 text-[10px] font-mono text-[#a39d99]">
                          {value}
                        </span>
                      ))}
                    </td>
                    <td className="num px-4 py-3 font-mono text-emerald-400 font-bold">{counts.hit}</td>
                    <td className="num px-4 py-3 font-mono text-amber-400">{counts.miss}</td>
                    <td className="num px-4 py-3 font-mono text-[#a39d99]">{counts.bypass}</td>
                    <td className="num px-4 py-3 font-mono text-[#a39d99]">{counts.stale}</td>
                    <td className="num px-4 py-3 font-mono font-bold text-white">
                      {lookups > 0 ? formatPercent(counts.hit / lookups) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button size="sm" variant="secondary" onClick={() => setConfirmRoute(route)}>
                        <Trash2 aria-hidden className="size-3.5 text-red-400" /> Invalidate
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      <p className="text-xs text-[#a39d99]">
        Invalidation bumps a per-route version counter, so every existing key for that route becomes unreachable
        immediately. Old entries expire by TTL.
      </p>

      <ConfirmDialog
        open={Boolean(confirmRoute)}
        onOpenChange={(open) => {
          if (!open) setConfirmRoute(null);
        }}
        title={`Invalidate cache for ${confirmRoute?.id ?? 'route'}?`}
        description="Every cached response for this route will stop being served. In-flight fills may still complete."
        confirmLabel={invalidating ? 'Invalidating…' : `Invalidate ${confirmRoute?.id ?? ''}`}
        tone="danger"
        onConfirm={() => {
          if (confirmRoute) void invalidate(confirmRoute);
        }}
      />
    </div>
  );
}
