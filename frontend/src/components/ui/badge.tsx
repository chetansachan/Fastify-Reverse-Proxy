import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export type Tone = 'neutral' | 'ok' | 'warn' | 'bad' | 'info';

const TONES: Record<Tone, string> = {
  neutral: 'border-[#f0e3de]/15 bg-[#151414] text-[#9a9390]',
  ok: 'border-emerald-500/30 bg-emerald-950/40 text-emerald-400',
  warn: 'border-amber-500/30 bg-amber-950/40 text-amber-400',
  bad: 'border-red-500/30 bg-red-950/40 text-red-400',
  info: 'border-[#ff5e1f]/40 bg-[#ff5e1f]/15 text-[#ff854d]',
};

export function Badge({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-medium leading-4',
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
