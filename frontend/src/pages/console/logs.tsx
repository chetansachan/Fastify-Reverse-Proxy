// [fastify-proxy]: draft implementation v1
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { Pause, Play, Search, Trash2 } from 'lucide-react';
import { useConsoleStore } from '../../admin/store';
import type { RequestEvent } from '../../admin/types';
import { formatClock, formatMs, statusClass, truncate } from '../../lib/format';
import { cn } from '../../lib/cn';
import { PageHeader } from '../../components/layout/page';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Input, Select } from '../../components/ui/field';
import { Drawer } from '../../components/ui/dialog';
import { CopyButton } from '../../components/data/copy-button';
import { EmptyState } from '../../components/data/states';
import { useDocumentTitle } from '../../app/layouts/root-layout';

interface LogFilters {
  route: string;
  status: string;
  cache: string;
  reqId: string;
}

export function LogsPage() {
  useDocumentTitle('Request log · Gateway Console');
  const search = useSearch({ strict: false }) as Partial<LogFilters>;
  const events = useConsoleStore((state) => state.events);
  const pending = useConsoleStore((state) => state.pending);
  const paused = useConsoleStore((state) => state.paused);
  const setPaused = useConsoleStore((state) => state.setPaused);
  const resume = useConsoleStore((state) => state.resume);
  const clearEvents = useConsoleStore((state) => state.clearEvents);

  const [filters, setFilters] = useState<LogFilters>({
    route: search.route ?? '',
    status: search.status ?? 'all',
    cache: search.cache ?? 'all',
    reqId: search.reqId ?? '',
  });
  const [selected, setSelected] = useState<RequestEvent | null>(null);

  useEffect(() => {
    const params = new URLSearchParams();
    if (filters.route) params.set('route', filters.route);
    if (filters.status && filters.status !== 'all') params.set('status', filters.status);
    if (filters.cache && filters.cache !== 'all') params.set('cache', filters.cache);
    if (filters.reqId) params.set('reqId', filters.reqId);
    const query = params.toString();
    window.history.replaceState(null, '', query ? `${window.location.pathname}?${query}` : window.location.pathname);
  }, [filters]);

  const filtered = useMemo(
    () =>
      events.filter((event) => {
        if (filters.route && !event.route.toLowerCase().includes(filters.route.toLowerCase())) return false;
        if (filters.status !== 'all' && statusClass(event.status) !== filters.status) return false;
        if (filters.cache !== 'all' && event.cache !== filters.cache) return false;
        if (filters.reqId && !event.reqId.includes(filters.reqId)) return false;
        return true;
      }),
    [events, filters],
  );

  const visible = filtered.slice(0, 200);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="LIVE EVENT AUDIT"
        title="Request Log"
        description="One sanitized line per request from the admin SSE stream. The stream is bounded and batched; filters live in the URL."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {paused ? (
              <Button
                size="sm"
                onClick={() => {
                  const count = resume();
                  setPaused(false);
                  if (count > 0) setSelected(null);
                }}
              >
                <Play aria-hidden className="size-3.5" /> Resume
                {pending.length > 0 ? ` (${pending.length} new)` : ''}
              </Button>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => setPaused(true)}>
                <Pause aria-hidden className="size-3.5" /> Pause
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={clearEvents}>
              <Trash2 aria-hidden className="size-3.5" /> Clear
            </Button>
          </div>
        }
      />

      <div className="grid gap-3 rounded-sm border border-[#f0e3de]/15 bg-[#141312] p-4 shadow-xl sm:grid-cols-2 lg:grid-cols-4">
        <Input
          label="Route ID"
          placeholder="users"
          value={filters.route}
          onChange={(event) => setFilters((current) => ({ ...current, route: event.target.value }))}
        />
        <Select
          label="Status Class"
          value={filters.status}
          onChange={(status) => setFilters((current) => ({ ...current, status }))}
          options={[
            { value: 'all', label: 'All statuses' },
            { value: '2xx', label: '2xx Success' },
            { value: '4xx', label: '4xx Client Error' },
            { value: '5xx', label: '5xx Server Error' },
          ]}
        />
        <Select
          label="Cache Result"
          value={filters.cache}
          onChange={(cache) => setFilters((current) => ({ ...current, cache }))}
          options={[
            { value: 'all', label: 'All cache results' },
            { value: 'HIT', label: 'HIT' },
            { value: 'MISS', label: 'MISS' },
            { value: 'BYPASS', label: 'BYPASS' },
            { value: 'STALE', label: 'STALE' },
          ]}
        />
        <Input
          label="Request ID"
          placeholder="Filter by UUID"
          value={filters.reqId}
          onChange={(event) => setFilters((current) => ({ ...current, reqId: event.target.value }))}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#a39d99]">
        <p className="flex items-center gap-1.5 font-medium">
          <Search aria-hidden className="size-3.5 text-[#ff5e1f]" />
          <span className="text-white font-mono">{filtered.length}</span> matching of{' '}
          <span className="text-white font-mono">{events.length}</span> buffered events
          {paused ? ` · ${pending.length} waiting` : ''}
        </p>
        {filtered.length > visible.length ? <p className="text-[11px]">Showing newest 200 events.</p> : null}
      </div>

      {visible.length === 0 ? (
        <EmptyState
          title="No events yet"
          body="Send a request from the Request Lab. If the stream is paused, resume it or wait for new events."
          action={
            <Link to="/lab" className="mt-2 text-xs text-[#ff5e1f] font-semibold underline">
              Open Request Lab
            </Link>
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-sm border border-[#f0e3de]/15 bg-[#141312] shadow-xl scroll-region">
          <table className="w-full min-w-[60rem] text-left text-xs">
            <caption className="sr-only">Live request log, newest first</caption>
            <thead className="sticky top-0 z-10 bg-[#181615] text-[#a39d99] border-b border-[#f0e3de]/10 uppercase text-[11px] font-semibold tracking-wider">
              <tr>
                <th scope="col" className="px-3.5 py-2.5">Time</th>
                <th scope="col" className="px-3.5 py-2.5">Request</th>
                <th scope="col" className="px-3.5 py-2.5">Route</th>
                <th scope="col" className="px-3.5 py-2.5">Status</th>
                <th scope="col" className="px-3.5 py-2.5">Duration</th>
                <th scope="col" className="px-3.5 py-2.5">Instance</th>
                <th scope="col" className="px-3.5 py-2.5">Cache</th>
                <th scope="col" className="px-3.5 py-2.5">User Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f0e3de]/10 text-[#f0e3de]">
              {visible.map((event) => (
                <tr key={`${event.reqId}-${event.ts}`} className="hover:bg-[#191817] transition-colors">
                  <td className="mono px-3.5 py-2 text-[#a39d99] text-[11px]">{formatClock(event.ts)}</td>
                  <th scope="row" className="px-3.5 py-2 text-left font-normal">
                    <button
                      type="button"
                      onClick={() => setSelected(event)}
                      className="mono max-w-72 truncate text-left underline-offset-2 hover:underline cursor-pointer flex items-center gap-2"
                      title={`${event.method} ${event.path}`}
                    >
                      <span
                        className={cn(
                          'font-bold font-mono text-[10px] px-1.5 py-0.5 rounded-xs border',
                          event.method === 'GET'
                            ? 'text-emerald-400 bg-emerald-950/30 border-emerald-500/20'
                            : event.method === 'POST'
                              ? 'text-[#ff854d] bg-[#ff5e1f]/10 border-[#ff5e1f]/30'
                              : event.method === 'DELETE'
                                ? 'text-red-400 bg-red-950/30 border-red-500/20'
                                : 'text-amber-400 bg-amber-950/30 border-amber-500/20',
                        )}
                      >
                        {event.method}
                      </span>
                      <span className="text-white hover:text-[#ff854d] font-mono text-xs">{event.path}</span>
                    </button>
                    {event.gatewayError ? (
                      <span className="mt-1 inline-block">
                        <Badge tone="warn">gateway</Badge>
                      </span>
                    ) : null}
                  </th>
                  <td className="px-3.5 py-2 text-[#e2dedb] font-mono text-xs">{event.route}</td>
                  <td className="px-3.5 py-2">
                    <span
                      className={cn(
                        'inline-flex items-center px-2 py-0.5 rounded-xs text-[11px] font-mono font-bold border',
                        event.status >= 500
                          ? 'border-red-500/30 bg-red-950/40 text-red-400'
                          : event.status >= 400
                            ? 'border-amber-500/30 bg-amber-950/40 text-amber-400'
                            : event.status >= 300
                              ? 'border-blue-500/30 bg-blue-950/40 text-blue-400'
                              : 'border-emerald-500/30 bg-emerald-950/40 text-emerald-400',
                      )}
                    >
                      {event.status}
                    </span>
                  </td>
                  <td className="num px-3.5 py-2 text-white font-mono text-xs">{formatMs(event.durationMs)}</td>
                  <td className="mono px-3.5 py-2 text-[#a39d99] text-xs">{event.instance ? truncate(event.instance, 22) : '—'}</td>
                  <td className="px-3.5 py-2">
                    {event.cache ? (
                      <span
                        className={cn(
                          'inline-flex items-center px-1.5 py-0.5 rounded-xs text-[10px] font-mono font-bold border',
                          event.cache === 'HIT'
                            ? 'border-emerald-500/30 bg-emerald-950/30 text-emerald-400'
                            : 'border-[#f0e3de]/10 bg-[#151414] text-[#a39d99]',
                        )}
                      >
                        {event.cache}
                      </span>
                    ) : (
                      <span className="text-[#a39d99]">—</span>
                    )}
                  </td>
                  <td className="mono px-3.5 py-2 text-[#a39d99] text-xs">{event.userIdHash ? truncate(event.userIdHash, 14) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-xs text-[#a39d99]">
        Bounded ring buffer: 5,000 events, flushed once per animation frame. No live region is attached to this table.
      </p>

      <Drawer
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title="Request event"
        description={selected ? `${selected.method} ${selected.path}` : undefined}
      >
        {selected ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge tone={selected.status >= 500 ? 'bad' : selected.status >= 400 ? 'warn' : 'ok'}>
                {selected.status}
              </Badge>
              <Badge tone={selected.gatewayError ? 'warn' : 'neutral'}>
                {selected.gatewayError ? 'gateway generated' : 'upstream response'}
              </Badge>
              {selected.cache ? <Badge tone="info">{selected.cache}</Badge> : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="mono min-w-0 break-all text-xs text-ink-subtle">{selected.reqId}</span>
              <CopyButton value={selected.reqId} label="Copy ID" />
              {selected.method === 'GET' ? (
                <Link
                  to="/lab"
                  search={{ method: 'GET', path: selected.path }}
                  className="text-xs text-ink underline"
                >
                  Open in Request Lab
                </Link>
              ) : null}
            </div>

            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs text-ink-subtle">Route</dt>
                <dd className="text-ink">{selected.route}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-subtle">Duration</dt>
                <dd className="num text-ink">{formatMs(selected.durationMs)}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-subtle">Upstream</dt>
                <dd className="mono break-all text-ink">{selected.upstream ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-subtle">Instance</dt>
                <dd className="mono break-all text-ink">{selected.instance ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-subtle">User hash</dt>
                <dd className="mono text-ink">{selected.userIdHash ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-subtle">Retries</dt>
                <dd className="num text-ink">{selected.retries}</dd>
              </div>
            </dl>

            <pre className="mono overflow-auto rounded-xs border border-line-soft bg-panel p-3 text-[11px] text-ink">
              {JSON.stringify(selected, null, 2)}
            </pre>
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
