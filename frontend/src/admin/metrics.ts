// [fastify-proxy]: draft implementation v1
export interface MetricsSample {
  name: string;
  labels: Record<string, string>;
  value: number;
}

const SAMPLE_RE = /^([a-zA-Z_:][a-zA-Z0-9_:]*)(?:\{(.*)\})?\s+(\S+)(?:\s+\d+)?$/;
const LABEL_RE = /([a-zA-Z_][a-zA-Z0-9_]*)="((?:[^"\\]|\\.)*)"/g;

function unescapeLabel(value: string): string {
  return value.replace(/\\"/g, '"').replace(/\\\\/g, '\\');
}

export function parsePrometheus(text: string): MetricsSample[] {
  const samples: MetricsSample[] = [];
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const match = SAMPLE_RE.exec(line);
    if (!match) continue;

    const name = match[1];
    const labelBlock = match[2] ?? '';
    const rawValue = match[3];
    if (!name || !rawValue) continue;

    const value = Number(rawValue);
    if (!Number.isFinite(value)) continue;

    const labels: Record<string, string> = {};
    for (const labelMatch of labelBlock.matchAll(LABEL_RE)) {
      const key = labelMatch[1];
      const labelValue = labelMatch[2];
      if (key && labelValue !== undefined) labels[key] = unescapeLabel(labelValue);
    }

    samples.push({ name, labels, value });
  }
  return samples;
}

export function sumSamples(
  samples: readonly MetricsSample[],
  name: string,
  filter?: (sample: MetricsSample) => boolean,
): number {
  let total = 0;
  for (const sample of samples) {
    if (sample.name !== name) continue;
    if (filter && !filter(sample)) continue;
    total += sample.value;
  }
  return total;
}

export function labelsOf(samples: readonly MetricsSample[], name: string, label: string): string[] {
  const values = new Set<string>();
  for (const sample of samples) {
    if (sample.name === name) {
      const value = sample.labels[label];
      if (value) values.add(value);
    }
  }
  return [...values].sort();
}

export function histogramQuantile(
  samples: readonly MetricsSample[],
  baseName: string,
  quantile: number,
  filter?: (sample: MetricsSample) => boolean,
): number | null {
  const bucketName = `${baseName}_bucket`;
  const buckets = new Map<number, number>();

  for (const sample of samples) {
    if (sample.name !== bucketName) continue;
    if (filter && !filter(sample)) continue;
    const le = sample.labels.le;
    if (!le) continue;
    const upper = le === '+Inf' ? Number.POSITIVE_INFINITY : Number(le);
    if (Number.isNaN(upper)) continue;
    buckets.set(upper, (buckets.get(upper) ?? 0) + sample.value);
  }

  if (buckets.size === 0) return null;
  const sorted = [...buckets.entries()].sort(([a], [b]) => a - b);
  const total = sorted[sorted.length - 1]?.[1] ?? 0;
  if (total <= 0) return null;

  const target = quantile * total;
  let previousUpper = 0;
  let previousCumulative = 0;

  for (const [upper, cumulative] of sorted) {
    if (cumulative >= target) {
      if (upper === Number.POSITIVE_INFINITY) return previousUpper;
      const span = cumulative - previousCumulative;
      if (span <= 0) return upper;
      return previousUpper + ((upper - previousUpper) * (target - previousCumulative)) / span;
    }
    previousUpper = Number.isFinite(upper) ? upper : previousUpper;
    previousCumulative = cumulative;
  }

  return previousUpper;
}

export interface DerivedMetrics {
  at: number;
  requestsPerSecond: number;
  requestsByClass: { '2xx': number; '3xx': number; '4xx': number; '5xx': number };
  errorsPerSecond: number;
  cache: { hit: number; miss: number; bypass: number; stale: number; hitRatio: number };
  rateLimitedPerSecond: number;
  shedPerSecond: number;
  retriesPerSecond: number;
  p50Ms: number | null;
  p95Ms: number | null;
  p99Ms: number | null;
  inflight: number;
  redis?: 'ok' | 'down';
}

function delta(
  previous: readonly MetricsSample[] | null,
  next: readonly MetricsSample[],
  name: string,
  filter?: (sample: MetricsSample) => boolean,
): number {
  const nextTotal = sumSamples(next, name, filter);
  if (!previous) return 0;
  const previousTotal = sumSamples(previous, name, filter);
  return nextTotal >= previousTotal ? nextTotal - previousTotal : 0;
}

export function deriveMetrics(
  previous: readonly MetricsSample[] | null,
  next: readonly MetricsSample[],
  elapsedMs: number,
): DerivedMetrics {
  const seconds = Math.max(elapsedMs / 1_000, 0.001);
  const byClass: DerivedMetrics['requestsByClass'] = { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 };

  for (const statusClass of ['2xx', '3xx', '4xx', '5xx'] as const) {
    const requests = delta(previous, next, 'gateway_requests_total', (sample) => sample.labels.status_class === statusClass);
    byClass[statusClass] = requests / seconds;
  }

  const cacheTotals: Record<string, number> = { HIT: 0, MISS: 0, BYPASS: 0, STALE: 0 };
  for (const result of Object.keys(cacheTotals)) {
    cacheTotals[result] = sumSamples(next, 'gateway_cache_events_total', (sample) => sample.labels.result === result);
  }
  const cacheLookups = (cacheTotals.HIT ?? 0) + (cacheTotals.MISS ?? 0) + (cacheTotals.STALE ?? 0);

  return {
    at: Date.now(),
    requestsPerSecond: byClass['2xx'] + byClass['3xx'] + byClass['4xx'] + byClass['5xx'],
    requestsByClass: byClass,
    errorsPerSecond: byClass['5xx'],
    cache: {
      hit: cacheTotals.HIT ?? 0,
      miss: cacheTotals.MISS ?? 0,
      bypass: cacheTotals.BYPASS ?? 0,
      stale: cacheTotals.STALE ?? 0,
      hitRatio: cacheLookups > 0 ? (cacheTotals.HIT ?? 0) / cacheLookups : 0,
    },
    rateLimitedPerSecond: delta(previous, next, 'gateway_rate_limited_total') / seconds,
    shedPerSecond: delta(previous, next, 'gateway_load_shed_total') / seconds,
    retriesPerSecond: delta(previous, next, 'gateway_retries_total') / seconds,
    p50Ms: (histogramQuantile(next, 'gateway_request_duration_seconds', 0.5) ?? 0) * 1_000 || null,
    p95Ms: (histogramQuantile(next, 'gateway_request_duration_seconds', 0.95) ?? 0) * 1_000 || null,
    p99Ms: (histogramQuantile(next, 'gateway_request_duration_seconds', 0.99) ?? 0) * 1_000 || null,
    inflight: sumSamples(next, 'gateway_inflight_requests'),
  };
}

export function sampleAt(samples: readonly MetricsSample[], name: string, label: string): number {
  return sumSamples(samples, name, (sample) => sample.labels.instance === label);
}
