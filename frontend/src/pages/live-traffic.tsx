import { useDeferredValue, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { CircleDot, Pause, Play, RefreshCw, Trash2, WifiOff } from 'lucide-react';
import { AdminApiError } from '../admin/client';
import { useHealthQuery, useMetricsHistory, useMetricsQuery } from '../admin/hooks';
import { useConsoleStore, type LinkState } from '../admin/store';
import type { RequestEvent } from '../admin/types';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardHeader, PageHeader } from '../components/ui/card';
import { Input } from '../components/ui/field';
import { formatMs, formatPercent, formatTime } from '../lib/format';
import { cn } from '../lib/cn';

const VISIBLE_ROWS = 150;

const LINK_COPY: Record<LinkState, { label: string; tone: 'ok' | 'warn' | 'bad' | 'neutral'; note: string }> = {
  live: { label: 'Live', tone: 'ok', note: 'New requests appear here as they happen.' },
  connecting: { label: 'Connecting', tone: 'neutral', note: 'Opening the live feed…' },
  reconnecting: { label: 'Reconnecting', tone: 'warn', note: 'The live feed dropped and is retrying.' },
  degraded: { label: 'Paused', tone: 'warn', note: 'The live feed dropped. Numbers above still refresh every 5 s.' },
  unauthorized: {
    label: 'Token rejected',
    tone: 'bad',
    note: 'The gateway refused the admin token, so the live feed is off. Set it with the Admin token button.',
  },
  unreachable: {
    label: 'Gateway unreachable',
    tone: 'bad',
    note: 'The console cannot reach the gateway. Start it, then reload this page.',
  },
};

function statusTone(status: number): 'ok' | 'warn' | 'bad' | 'neutral' {
  if (status >= 200 && status < 300) return 'ok';
  if (status >= 300 && status < 400) return 'neutral';
  if (status >= 400 && status < 500) return 'warn';
  if (status >= 500) return 'bad';
  return 'neutral';
}

function resultWord(status: number): string {
  if (status >= 200 && status < 300) return 'ok';
  if (status === 401) return 'no token';
  if (status === 403) return 'not allowed';
  if (status === 404) return 'no route';
  if (status === 429) return 'rate limited';
  if (status >= 500) return 'failed';
  if (status >= 400) return 'rejected';
  return 'other';
}

export function LiveTrafficPage() {
  const linkState = useConsoleStore((state) => state.linkState);
  const events = useConsoleStore((state) => state.events);
  const totalReceived = useConsoleStore((state) => state.totalReceived);
  const paused = useConsoleStore((state) => state.paused);
  const setPaused = useConsoleStore((state) => state.setPaused);
  const resume = useConsoleStore((state) => state.resume);
  const clearEvents = useConsoleStore((state) => state.clearEvents);

  const metrics = useMetricsHistory();
  const health = useHealthQuery();
  const metricsQuery = useMetricsQuery();

  const [filter, setFilter] = useState('');
  const deferredFilter = useDeferredValue(filter);

  const link = LINK_COPY[linkState];
  const latest = metrics.latest?.derived ?? null;

  const rows = useMemo(() => {
    const needle = deferredFilter.trim().toLowerCase();
    const matching = needle
      ? events.filter((event) =>
          `${event.method} ${event.path} ${event.status} ${event.route} ${event.instance ?? ''} ${event.reqId}`
            .toLowerCase()
            .includes(needle),
        )
      : events;
    return matching.slice(0, VISIBLE_ROWS);
  }, [events, deferredFilter]);

  const metricsError =
    metricsQuery.error instanceof AdminApiError && metricsQuery.error.status === 401
      ? 'The gateway refused the admin token, so the numbers above also cannot refresh.'
      : metricsQuery.error
        ? 'Could not read /metrics from the gateway.'
        : null;

  const errorRate =
    latest && latest.requestsPerSecond > 0 ? latest.errorsPerSecond / latest.requestsPerSecond : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Live traffic"
        description={
          <>
            What the gateway is doing right now. The four numbers refresh every 5 seconds from{' '}
            <code className="mono">/metrics</code>; the list below streams in from{' '}
            <code className="mono">/admin/events</code> as each request finishes.
          </>
        }
        action={
          <Badge tone={link.tone}>
            <CircleDot aria-hidden className="size-3.5" />
            {link.label}
          </Badge>
        }
      />

      {linkState === 'live' ? null : <p className="text-sm text-ink-soft">{link.note}</p>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi
          label="Requests per second"
          value={latest ? latest.requestsPerSecond.toFixed(1) : '—'}
          hint="Averaged over the last 5 seconds"
        />
        <Kpi
          label="Failing requests"
          value={latest ? formatPercent(errorRate) : '—'}
          tone={errorRate > 0.1 ? 'bad' : errorRate > 0 ? 'warn' : 'neutral'}
          hint="Share answered with a 5xx error"
        />
        <Kpi
          label="Answered from cache"
          value={latest ? formatPercent(latest.cache.hitRatio, 0) : '—'}
          tone="brand"
          hint="No service was called for these"
        />
        <Kpi
          label="Slow requests (p95)"
          value={latest?.p95Ms ? formatMs(latest.p95Ms) : '—'}
          hint="95% of requests were faster than this"
        />
      </div>

      {metricsError ? (
        <p className="rounded-xl border border-warn-line bg-warn-soft p-3 text-sm text-warn">{metricsError}</p>
      ) : null}

      {health.data ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 py-4">
          <p className="text-sm text-ink-soft">
            Gateway <span className="font-medium text-ink">{health.data.status}</span> · Redis{' '}
            <span className="font-medium text-ink">{health.data.redis}</span> · uptime{' '}
            {Math.round(health.data.uptimeSec / 60)} min ·{' '}
            {latest ? `${latest.inflight} in flight` : 'in-flight count unavailable'}
          </p>
          <Link to="/services" className="text-sm font-medium text-ink-soft underline-offset-4 hover:text-brand hover:underline">
            See which services are up
          </Link>
        </Card>
      ) : null}

      <Card>
        <CardHeader
          title="Requests as they happen"
          description={
            events.length === 0
              ? 'Newest first. Nothing has been logged yet this session.'
              : `${totalReceived.toLocaleString()} ${totalReceived === 1 ? 'request' : 'requests'} this session, newest first.`
          }
          action={
            <>
              <Input
                label="Search requests"
                hideLabel
                placeholder="Filter by path, status or id"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                className="h-9 w-56"
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  if (paused) resume();
                  else setPaused(true);
                }}
              >
                {paused ? <Play aria-hidden className="size-4" /> : <Pause aria-hidden className="size-4" />}
                {paused ? 'Resume' : 'Pause'}
              </Button>
              <Button variant="ghost" size="sm" onClick={clearEvents} disabled={events.length === 0}>
                <Trash2 aria-hidden className="size-4" />
                Clear
              </Button>
            </>
          }
        />

        {paused ? (
          <p className="mb-3 rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-sm text-warn">
            Paused. New requests are still counted but not added to the list until you resume.
          </p>
        ) : null}

        {rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line px-6 py-12 text-center">
            {linkState === 'unreachable' || linkState === 'unauthorized' ? (
              <WifiOff aria-hidden className="size-7 text-ink-faint" />
            ) : (
              <RefreshCw aria-hidden className="size-7 text-ink-faint" />
            )}
            <p className="mt-3 font-medium text-ink">
              {events.length === 0 ? 'No requests logged yet' : 'No requests match that filter'}
            </p>
            <p className="mt-1 max-w-md text-sm text-ink-soft">
              {events.length === 0
                ? 'Send one from Trace, or run the traffic through the gateway from a terminal.'
                : 'Clear the filter to see everything.'}
            </p>
            {events.length === 0 ? (
              <Link
                to="/"
                className="mt-4 inline-flex h-10 items-center rounded-xl bg-brand px-4 text-sm font-semibold text-on-brand transition-colors hover:bg-brand-hover"
              >
                Trace
              </Link>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[46rem] text-left text-sm">
              <caption className="sr-only">
                Requests handled by the gateway, newest first. Showing {rows.length} of {events.length}.
              </caption>
              <thead className="text-[11px] uppercase tracking-wider text-ink-faint">
                <tr className="border-b border-line">
                  <th scope="col" className="py-2.5 pr-4 font-medium">Time</th>
                  <th scope="col" className="py-2.5 pr-4 font-medium">Request</th>
                  <th scope="col" className="py-2.5 pr-4 font-medium">Result</th>
                  <th scope="col" className="py-2.5 pr-4 font-medium">Answered by</th>
                  <th scope="col" className="py-2.5 pr-4 font-medium">Cache</th>
                  <th scope="col" className="py-2.5 font-medium">Took</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((event) => (
                  <EventRow key={event.reqId} event={event} />
                ))}
              </tbody>
            </table>
            {events.length > VISIBLE_ROWS ? (
              <p className="mt-2 text-sm text-ink-faint">
                Showing the newest {VISIBLE_ROWS} of {events.length.toLocaleString()}. Use the search box to narrow it
                down.
              </p>
            ) : null}
          </div>
        )}
      </Card>
    </div>
  );
}

function EventRow({ event }: { event: RequestEvent }) {
  return (
    <tr className="border-t border-line/80 align-top transition-colors hover:bg-card-raised/60">
      <td className="mono num py-2.5 pr-4 text-ink-faint">{formatTime(event.ts)}</td>
      <td className="py-2.5 pr-4">
        <span className="mono text-ink">
          <span className="font-medium">{event.method}</span> {event.path}
        </span>
        <span className="mono block text-xs text-ink-faint">{event.reqId}</span>
      </td>
      <td className="py-2.5 pr-4">
        <Badge tone={statusTone(event.status)}>
          {event.status} {resultWord(event.status)}
        </Badge>
      </td>
      <td className="mono py-2.5 pr-4 text-ink-soft">{shortInstance(event.instance ?? event.upstream)}</td>
      <td className="py-2.5 pr-4">
        {event.cache ? (
          <span className={cn('text-ink-soft', event.cache === 'HIT' && 'font-medium text-brand')}>
            {event.cache === 'HIT' ? 'hit' : event.cache.toLowerCase()}
          </span>
        ) : (
          <span className="text-ink-faint">—</span>
        )}
      </td>
      <td className="mono num py-2.5 text-ink-soft">{formatMs(event.durationMs)}</td>
    </tr>
  );
}

function Kpi({
  label,
  value,
  hint,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  hint: string;
  tone?: 'neutral' | 'warn' | 'bad' | 'brand';
}) {
  return (
    <div className="rounded-[var(--radius-card)] border border-line bg-card p-5">
      <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-ink-faint">{label}</p>
      <p
        className={cn(
          'mono num mt-2 text-3xl font-semibold leading-none tracking-tight',
          tone === 'neutral' && 'text-ink',
          tone === 'brand' && 'text-brand',
          tone === 'warn' && 'text-warn',
          tone === 'bad' && 'text-bad',
        )}
      >
        {value}
      </p>
      <p className="mt-2 text-xs text-ink-faint">{hint}</p>
    </div>
  );
}

function shortInstance(value: string | null): string {
  if (!value) return '—';
  return value.replace(/^https?:\/\//, '').replace(/\/$/, '');
}
