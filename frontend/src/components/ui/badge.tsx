import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export type Tone = 'neutral' | 'ok' | 'warn' | 'bad' | 'brand';

const TONES: Record<Tone, string> = {
  neutral: 'border-line-strong bg-card-raised text-ink-soft',
  ok: 'border-brand/35 bg-brand-soft text-brand-ink',
  warn: 'border-warn-line bg-warn-soft text-warn',
  bad: 'border-bad-line bg-bad-soft text-bad',
  brand: 'border-brand/35 bg-brand-soft text-brand-ink',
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
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-sm font-medium',
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
