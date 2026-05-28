import { describe, expect, it } from 'vitest';
import { deriveMetrics, histogramQuantile, parsePrometheus, sumSamples } from './metrics';

describe('parsePrometheus', () => {
  it('parses samples, labels and escaped values', () => {
    const samples = parsePrometheus(`
# HELP gateway_requests_total Total requests
gateway_requests_total{route="users",status_class="2xx",cache="HIT"} 12
gateway_requests_total{route="users",status_class="5xx",cache="NONE"} 3
gateway_upstream_healthy{upstream="users",instance="http://users-1:3001"} 1
custom_metric{message="say \\"hi\\""} 4.5
`);
    expect(samples).toHaveLength(4);
    expect(samples[0]).toMatchObject({
      name: 'gateway_requests_total',
      labels: { route: 'users', status_class: '2xx', cache: 'HIT' },
      value: 12,
    });
    expect(samples[3]?.labels.message).toBe('say "hi"');
  });

  it('ignores malformed and non-finite lines', () => {
    const samples = parsePrometheus('broken line here\nmetric 1\nmetric NaN\n');
    expect(samples).toEqual([{ name: 'metric', labels: {}, value: 1 }]);
  });
});

describe('histogramQuantile', () => {
  const samples = parsePrometheus(`
gateway_request_duration_seconds_bucket{route="users",le="0.01"} 10
gateway_request_duration_seconds_bucket{route="users",le="0.1"} 90
gateway_request_duration_seconds_bucket{route="users",le="+Inf"} 100
`);

  it('interpolates inside a bucket', () => {
    expect(histogramQuantile(samples, 'gateway_request_duration_seconds', 0.5)).toBeCloseTo(0.055, 4);
  });

  it('clamps at the previous finite bucket when the target is in +Inf', () => {
    expect(histogramQuantile(samples, 'gateway_request_duration_seconds', 0.95)).toBeCloseTo(0.1, 4);
  });

  it('returns null without buckets', () => {
    expect(histogramQuantile([], 'gateway_request_duration_seconds', 0.95)).toBeNull();
  });
});

describe('deriveMetrics', () => {
  const before = parsePrometheus(`
gateway_requests_total{status_class="2xx",route="users"} 100
gateway_requests_total{status_class="5xx",route="users"} 10
gateway_cache_events_total{result="HIT",route="users"} 30
gateway_cache_events_total{result="MISS",route="users"} 20
gateway_rate_limited_total{route="users"} 4
gateway_request_duration_seconds_bucket{le="0.01"} 50
gateway_request_duration_seconds_bucket{le="+Inf"} 100
`);

  const after = parsePrometheus(`
gateway_requests_total{status_class="2xx",route="users"} 160
gateway_requests_total{status_class="5xx",route="users"} 20
gateway_cache_events_total{result="HIT",route="users"} 60
gateway_cache_events_total{result="MISS",route="users"} 30
gateway_rate_limited_total{route="users"} 8
gateway_request_duration_seconds_bucket{le="0.01"} 60
gateway_request_duration_seconds_bucket{le="+Inf"} 120
`);

  it('computes rates from counter deltas', () => {
    const derived = deriveMetrics(before, after, 2_000);
    expect(derived.requestsByClass['2xx']).toBe(30);
    expect(derived.requestsByClass['5xx']).toBe(5);
    expect(derived.requestsPerSecond).toBe(35);
    expect(derived.rateLimitedPerSecond).toBe(2);
  });

  it('computes a cache hit ratio from totals', () => {
    const derived = deriveMetrics(before, after, 2_000);
    expect(derived.cache.hit).toBe(60);
    expect(derived.cache.miss).toBe(30);
    expect(derived.cache.hitRatio).toBeCloseTo(60 / 90, 5);
  });

  it('treats counter resets as no data for the interval', () => {
    const reset = parsePrometheus('gateway_requests_total{status_class="2xx",route="users"} 5');
    const derived = deriveMetrics(before, reset, 1_000);
    expect(derived.requestsByClass['2xx']).toBe(0);
  });

  it('sums gauges without a delta', () => {
    const samples = parsePrometheus('gateway_inflight_requests{upstream="users"} 3');
    expect(sumSamples(samples, 'gateway_inflight_requests')).toBe(3);
  });
});
