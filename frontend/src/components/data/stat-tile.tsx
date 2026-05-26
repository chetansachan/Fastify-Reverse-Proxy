// [fastify-proxy]: draft implementation v1
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';
import type { Tone } from '../ui/badge';

export function StatTile({
  label,
  value,
  hint,
  tone = 'neutral',
  stale = false,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: Tone;
  stale?: boolean;
}) {
  let numberPart: ReactNode = value;
  let unitPart: string | null = null;

  if (typeof value === 'string') {
    const parts = value.trim().split(/\s+/);
    if (parts.length === 2 && parts[0] && parts[1]) {
      numberPart = parts[0];
      unitPart = parts[1];
    }
  }

  return (
    <div
      className={cn(
        'rounded-sm border border-[#f0e3de]/15 bg-[#141312] p-4 transition-all duration-100 hover:border-[#ff5e1f]/40 hover:bg-[#181615]',
        stale && 'opacity-60',
      )}
    >
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#a39d99] truncate">{label}</p>
      <div className="mt-1 flex items-baseline gap-1.5 flex-nowrap overflow-hidden">
        <span
          className={cn(
            'num text-2xl font-bold font-mono tracking-tight whitespace-nowrap',
            tone === 'bad'
              ? 'text-red-400'
              : tone === 'warn'
                ? 'text-amber-400'
                : tone === 'info'
                  ? 'text-[#ff854d]'
                  : tone === 'ok'
                    ? 'text-emerald-400'
                    : 'text-white',
          )}
        >
          {numberPart}
        </span>
        {unitPart ? (
          <span className="text-xs font-semibold uppercase text-[#a39d99] whitespace-nowrap">
            {unitPart}
          </span>
        ) : null}
      </div>
      {hint ? <p className="mt-1 text-[11px] text-[#a39d99] truncate">{hint}</p> : null}
    </div>
  );
}
