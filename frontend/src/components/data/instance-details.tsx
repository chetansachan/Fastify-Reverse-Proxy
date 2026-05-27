import { Link } from '@tanstack/react-router';
import { useConfigQuery } from '../../admin/hooks';
import { useConsoleStore } from '../../admin/store';
import type { InstanceSnapshot } from '../../admin/types';
import { formatClock, formatMs } from '../../lib/format';
import { CircuitStatus, HealthStatus } from '../data/status';
import { Badge } from '../ui/badge';

export function InstanceDetails({
  upstreamName,
  instance,
}: {
  upstreamName: string;
  instance: InstanceSnapshot;
}) {
  const config = useConfigQuery();
  const transitions = useConsoleStore((state) => state.transitions);
  const upstreamConfig = config.data?.upstreams[upstreamName];
  const relevant = transitions.filter((transition) => transition.instance === instance.url);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <HealthStatus health={instance.health} />
        <CircuitStatus circuit={instance.circuit} />
        <Badge tone="neutral">{instance.inflight} inflight</Badge>
      </div>

      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs text-ink-subtle">Upstream</dt>
          <dd className="mono mt-0.5 break-all text-ink">{upstreamName}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-subtle">Instance</dt>
          <dd className="mono mt-0.5 break-all text-ink">{instance.url}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-subtle">Last probe latency</dt>
          <dd className="mt-0.5 text-ink">{formatMs(instance.lastCheckMs)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-subtle">Last error</dt>
          <dd className="mono mt-0.5 break-all text-ink">{instance.lastError ?? '—'}</dd>
        </div>
      </dl>

      {upstreamConfig ? (
        <div>
          <h3 className="text-xs font-medium text-ink-subtle">Breaker window</h3>
          <p className="mt-1 text-sm text-ink">
            Opens when the failure rate is ≥ {(upstreamConfig.circuitBreaker.failureRate * 100).toFixed(0)}% over ≥{' '}
            {upstreamConfig.circuitBreaker.minRequests} requests in {upstreamConfig.circuitBreaker.windowMs / 1_000}s.
            Cool-down {upstreamConfig.circuitBreaker.openForMs / 1_000}s, {upstreamConfig.circuitBreaker.halfOpenProbes} probe
            {upstreamConfig.circuitBreaker.halfOpenProbes === 1 ? '' : 's'}.
          </p>
          <p className="mt-1 text-xs text-ink-subtle">
            Health probe: {upstreamConfig.healthCheck.path} every {upstreamConfig.healthCheck.intervalMs / 1_000}s
            (timeout {upstreamConfig.healthCheck.timeoutMs} ms, {upstreamConfig.healthCheck.unhealthyThreshold} failures
            to mark unhealthy).
          </p>
        </div>
      ) : null}

      <div>
        <h3 className="text-xs font-medium text-ink-subtle">Recent transitions</h3>
        {relevant.length === 0 ? (
          <p className="mt-1 text-xs text-ink-subtle">No transitions observed since this console connected.</p>
        ) : (
          <ol className="mt-1 space-y-1">
            {relevant.slice(0, 8).map((transition) => (
              <li key={transition.id} className="mono text-xs text-ink">
                {formatClock(transition.at)} · {transition.kind} {transition.from} → {transition.to}
              </li>
            ))}
          </ol>
        )}
      </div>

      <Link to="/chaos" className="inline-block text-xs text-ink underline">
        Open Chaos Lab for this instance
      </Link>
    </div>
  );
}
