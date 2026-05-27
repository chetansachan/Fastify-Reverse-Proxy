// [fastify-proxy]: draft implementation v1
import { useMemo } from 'react';
import { Database, Globe2, Server } from 'lucide-react';
import type { UpstreamsSnapshot } from '../../admin/types';
import { cn } from '../../lib/cn';
import { shortUrl } from '../../lib/format';
import { CircuitStatus, HealthStatus, ToneDot, UpstreamStatus } from '../data/status';

export function TopologyGraph({
  snapshot,
  selected,
  onSelect,
  requestsPerSecond,
  redisStatus,
}: {
  snapshot: UpstreamsSnapshot | null;
  selected: string | null;
  onSelect: (url: string) => void;
  requestsPerSecond: number | null;
  redisStatus: 'ok' | 'down' | null;
}) {
  const upstreams = useMemo(() => Object.values(snapshot?.upstreams ?? {}), [snapshot]);
  const positions = upstreams.map((_upstream, index) => 54 + index * 92);

  return (
    <div className="relative h-[28rem] overflow-hidden rounded-sm border border-[#f0e3de]/15 bg-[#100f0f] shadow-xl">
      <svg
        className="absolute inset-0 size-full pointer-events-none"
        viewBox="0 0 900 420"
        preserveAspectRatio="none"
        aria-hidden
      >
        <path d="M150 210 H300" stroke="rgba(240, 227, 222, 0.2)" strokeWidth="2" strokeDasharray="3 3" />
        <path d="M360 240 V330" stroke="rgba(240, 227, 222, 0.2)" strokeWidth="2" />
        <path d="M390 210 C 520 210, 540 120, 660 120" fill="none" stroke="rgba(240, 227, 222, 0.2)" strokeWidth="2" />
        {positions.map((y, index) => (
          <path
            key={index}
            d={`M390 210 C 520 210, 540 ${y}, 660 ${y}`}
            fill="none"
            stroke="rgba(240, 227, 222, 0.2)"
            strokeWidth="2"
          />
        ))}
      </svg>

      {/* NODE 1: Clients */}
      <div className="absolute left-[2%] top-[40%] w-[17%] rounded-sm border border-[#f0e3de]/20 bg-[#151414] p-3.5 shadow-md">
        <p className="flex items-center gap-1.5 text-xs font-bold text-white">
          <Globe2 aria-hidden className="size-3.5 text-[#ff5e1f]" /> Clients
        </p>
        <p className="mt-1 text-[11px] text-[#a39d99]">public network</p>
        <p className="num mt-2 text-sm font-mono font-bold text-white">{requestsPerSecond === null ? '—' : `${Math.round(requestsPerSecond)} req/s`}</p>
      </div>

      {/* NODE 2: Gateway */}
      <div className="absolute left-[32%] top-[38%] w-[16%] rounded-sm border border-[#ff5e1f] bg-[#191817] p-3.5 shadow-xl ring-1 ring-[#ff5e1f]/40 glow-orange">
        <p className="flex items-center gap-1.5 text-xs font-bold text-white">
          <Server aria-hidden className="size-3.5 text-[#ff5e1f]" /> Reverse Proxy
        </p>
        <p className="mt-1 text-[11px] font-semibold text-[#ff854d]">policy + proxy</p>
        <p className="mt-1 text-[11px] text-[#a39d99]">14 stage pipeline</p>
      </div>

      {/* NODE 3: Redis */}
      <div className="absolute left-[32%] top-[76%] w-[16%] rounded-sm border border-[#f0e3de]/20 bg-[#151414] p-3.5 shadow-md">
        <p className="flex items-center gap-1.5 text-xs font-bold text-white">
          <Database aria-hidden className="size-3.5 text-amber-400" /> Redis Cache
        </p>
        <p className="mt-1 flex items-center gap-1.5 text-[11px] text-[#e2dedb]">
          <ToneDot tone={redisStatus === 'down' ? 'bad' : redisStatus === 'ok' ? 'ok' : 'neutral'} />
          {redisStatus === 'down' ? 'Down (fail open)' : redisStatus === 'ok' ? 'Connected' : 'Unknown'}
        </p>
        <p className="mt-1 text-[10px] text-[#a39d99]">cache · limits · tokens</p>
      </div>

      {/* NODE 4: Upstreams */}
      <div className="absolute left-[64%] top-[4%] w-[34%] space-y-2 max-h-[26rem] overflow-y-auto pr-1">
        {upstreams.length === 0 ? (
          <p className="text-xs text-[#a39d99]">Waiting for upstream state…</p>
        ) : null}
        {upstreams.map((upstream) => (
          <section
            key={upstream.name}
            className="rounded-sm border border-[#f0e3de]/15 bg-[#151414] p-3 shadow-md"
            aria-label={`${upstream.name} instances`}
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-white">{upstream.name}</p>
              <UpstreamStatus status={upstream.status} />
            </div>
            <div className="grid gap-1.5">
              {upstream.instances.map((instance) => (
                <button
                  key={instance.url}
                  type="button"
                  aria-pressed={selected === instance.url}
                  onClick={() => onSelect(instance.url)}
                  className={cn(
                    'flex flex-wrap items-center gap-2 rounded-xs border px-2.5 py-1.5 text-left text-xs transition-all cursor-pointer',
                    selected === instance.url
                      ? 'border-[#ff5e1f] bg-[#ff5e1f]/15 shadow-sm'
                      : 'border-[#f0e3de]/10 bg-[#100f0f] hover:border-[#ff5e1f]/40 hover:bg-[#181615]',
                  )}
                >
                  <span className="mono min-w-0 flex-1 truncate font-mono text-white text-[11px]">{shortUrl(instance.url)}</span>
                  <HealthStatus health={instance.health} />
                  <CircuitStatus circuit={instance.circuit} />
                  <span className="num text-[11px] font-mono text-[#a39d99]">{instance.inflight} inflight</span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>

      <p className="absolute bottom-2 left-[2%] text-[10px] text-[#a39d99]">
        Live topology graph: health probes refresh every 2s.
      </p>
    </div>
  );
}
