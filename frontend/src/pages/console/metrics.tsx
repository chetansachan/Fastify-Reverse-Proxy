import { useMemo } from 'react';
import { useMetricsHistory, useMetricsQuery } from '../../admin/hooks';
import { sumSamples } from '../../admin/metrics';
import { formatAge, formatMs, formatPercent, formatRate } from '../../lib/format';
import { PageHeader, Section } from '../../components/layout/page';
import { StatTile } from '../../components/data/stat-tile';
import { EmptyState, ErrorState } from '../../components/data/states';
import { ChartPanel } from '../../components/viz/chart-panel';
import { useDocumentTitle } from '../../app/layouts/root-layout';

interface BucketRow {
  label: string;
  count: number;
  percent: number;
}

function latencyBuckets(samples: ReturnType<typeof useMetricsQuery>['data']): BucketRow[] {
  if (!samples) return [];
  const cumulative = new Map<number, number>();
  for (const sample of samples) {
    if (sample.name !== 'gateway_request_duration_seconds_bucket') continue;
    const le = sample.labels.le;
    if (!le) continue;
    const upper = le === '+Inf' ? Number.POSITIVE_INFINITY : Number(le);
    if (Number.isNaN(upper)) continue;
    cumulative.set(upper, (cumulative.get(upper) ?? 0) + sample.value);
  }
  const sorted = [...cumulative.entries()].sort(([a], [b]) => a - b);
  const total = sorted[sorted.length - 1]?.[1] ?? 0;
  let previous = 0;
  return sorted.map(([upper, count]) => {
    const bucketCount = Math.max(0, count - previous);
    previous = count;
    return {
      label: upper === Number.POSITIVE_INFINITY ? '+Inf' : `${Math.round(upper * 1_000)} ms`,
      count: bucketCount,
      percent: total > 0 ? bucketCount / total : 0,
    };
  });
}

export function MetricsPage() {
  useDocumentTitle('Metrics · Gateway Console');
  const { query, history, latest } = useMetricsHistory();
  const metrics = useMetricsQuery();
  const derived = latest?.derived ?? null;
  const stale = query.dataUpdatedAt !== 0 && Date.now() - query.dataUpdatedAt > 15_000;
  const timestamps = history.map((point) => point.at);

  const buckets = useMemo(() => latencyBuckets(metrics.data), [metrics.data]);
  const cacheTotals = useMemo(() => {
    if (!metrics.data) return null;
    return {
      HIT: sumSamples(metrics.data, 'gateway_cache_events_total', (sample) => sample.labels.result === 'HIT'),
      MISS: sumSamples(metrics.data, 'gateway_cache_events_total', (sample) => sample.labels.result === 'MISS'),
      BYPASS: sumSamples(metrics.data, 'gateway_cache_events_total', (sample) => sample.labels.result === 'BYPASS'),
      STALE: sumSamples(metrics.data, 'gateway_cache_events_total', (sample) => sample.labels.result === 'STALE'),
    };
  }, [metrics.data]);

  if (query.isError && !query.data) {
    return (
      <ErrorState
        title="Metrics unavailable"
        message={query.error instanceof Error ? query.error.message : 'Could not scrape /metrics'}
        onRetry={() => void query.refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="TELEMETRY & PROMETHEUS"
        title="Prometheus Telemetry"
        description="Scraped every 5 seconds. Rates are deltas between scrapes; percentiles are estimated from histogram buckets, not exact values."
        actions={
          <span className={`text-xs font-medium ${stale ? 'text-amber-400' : 'text-[#a39d99]'}`}>
            {query.dataUpdatedAt
              ? `Updated ${formatAge(query.dataUpdatedAt)}${stale ? ' · showing stale data' : ''}`
              : 'Waiting for a scrape'}
          </span>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <StatTile label="Requests" value={formatRate(derived?.requestsPerSecond)} hint="last scrape window" stale={stale} />
        <StatTile
          label="5xx errors"
          value={formatRate(derived?.errorsPerSecond)}
          tone={(derived?.errorsPerSecond ?? 0) > 0 ? 'bad' : 'neutral'}
          stale={stale}
        />
        <StatTile label="p50 latency" value={formatMs(derived?.p50Ms)} hint="estimated" stale={stale} />
        <StatTile label="p95 latency" value={formatMs(derived?.p95Ms)} hint="estimated" stale={stale} />
        <StatTile label="Cache hits" value={formatPercent(derived?.cache.hitRatio)} hint="all cacheable routes" stale={stale} />
        <StatTile
          label="Rate limited"
          value={formatRate(derived?.rateLimitedPerSecond)}
          hint="both tiers"
          stale={stale}
        />
      </div>

      {history.length < 2 ? (
        <EmptyState
          title="Collecting the first samples"
          body="Charts need at least two scrapes. The tiles above already reflect the latest scrape."
        />
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          <ChartPanel
            title="Request rate by status class"
            description="Derived from gateway_requests_total deltas."
            unit="req/s"
            timestamps={timestamps}
            series={[
              { label: '2xx', values: history.map((point) => point.derived.requestsByClass['2xx']) },
              { label: '4xx', values: history.map((point) => point.derived.requestsByClass['4xx']) },
              { label: '5xx', values: history.map((point) => point.derived.requestsByClass['5xx']) },
            ]}
          />
          <ChartPanel
            title="Latency percentiles"
            description="Estimated from histogram buckets; each point is a 5-second scrape."
            unit="ms"
            timestamps={timestamps}
            series={[
              { label: 'p50', values: history.map((point) => point.derived.p50Ms ?? 0) },
              { label: 'p95', values: history.map((point) => point.derived.p95Ms ?? 0) },
              { label: 'p99', values: history.map((point) => point.derived.p99Ms ?? 0) },
            ]}
          />
          <ChartPanel
            title="Rate limits and retries"
            description="Rate-limited requests, load shed events and bounded retries."
            unit="/s"
            timestamps={timestamps}
            series={[
              { label: 'rate limited', values: history.map((point) => point.derived.rateLimitedPerSecond) },
              { label: 'load shed', values: history.map((point) => point.derived.shedPerSecond) },
              { label: 'retries', values: history.map((point) => point.derived.retriesPerSecond) },
            ]}
          />

          <div className="rounded-sm border border-[#f0e3de]/15 bg-[#141312] p-4.5 shadow-xl transition-all duration-100 hover:border-[#ff5e1f]/30 hover:bg-[#181615]">
            <div className="mb-3.5 border-b border-[#f0e3de]/10 pb-2.5">
              <h3 className="text-sm font-bold text-white tracking-wide">Latency Histogram</h3>
              <p className="text-xs text-[#a39d99] mt-0.5">Bucket distribution from the latest scrape.</p>
            </div>
            {buckets.length === 0 ? (
              <p className="text-xs text-[#a39d99]">No histogram samples yet.</p>
            ) : (
              <>
                <ul className="space-y-2">
                  {buckets.map((bucket) => (
                    <li key={bucket.label}>
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="mono w-20 text-[#a39d99] font-mono text-xs">{bucket.label}</span>
                        <div className="h-2.5 flex-1 rounded-sm bg-[#1e1c1b] overflow-hidden">
                          <div
                            className="h-full rounded-sm bg-gradient-to-r from-[#ff5e1f] to-[#ff854d] shadow-[0_0_8px_rgba(255,94,31,0.3)] transition-all duration-300"
                            style={{ width: `${Math.max(bucket.count > 0 ? 2 : 0, Math.min(100, bucket.percent * 100)).toFixed(1)}%` }}
                          />
                        </div>
                        <span className="num w-16 text-right font-mono font-bold text-white">{bucket.count}</span>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-[11px] text-[#a39d99] border-t border-[#f0e3de]/10 pt-2">
                  Estimated percentile values derived from Prometheus histogram le buckets.
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {cacheTotals ? (
        <Section title="Cache events" description="Lifetime counters from gateway_cache_events_total.">
          <div className="overflow-x-auto rounded-sm border border-line-soft">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Cache event totals</caption>
              <thead className="bg-panel text-xs text-ink-subtle">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">Result</th>
                  <th scope="col" className="px-3 py-2 font-medium">Count</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(cacheTotals).map(([result, count]) => (
                  <tr key={result} className="border-t border-line-soft">
                    <th scope="row" className="px-3 py-2 font-medium text-ink">{result}</th>
                    <td className="num px-3 py-2">{count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      ) : null}

      <p className="text-xs text-ink-subtle">
        Exact Prometheus samples are available at <span className="mono">/metrics</span>. This page never invents a
        metric that the gateway does not export.
      </p>
    </div>
  );
}
