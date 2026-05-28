import { Check, CircleDot, Loader2, PlugZap, Radio, WifiOff, X } from 'lucide-react';
import { useConsoleStore, type LinkState } from '../../admin/store';
import { cn } from '../../lib/cn';

const LABELS: Record<LinkState, string> = {
  connecting: 'Connecting',
  live: 'Live',
  degraded: 'Degraded',
  reconnecting: 'Reconnecting',
  unauthorized: 'Unauthorized',
  unreachable: 'Unreachable',
};

const TONE: Record<LinkState, string> = {
  connecting: 'text-ink-subtle',
  live: 'text-ok',
  degraded: 'text-warn',
  reconnecting: 'text-warn',
  unauthorized: 'text-bad',
  unreachable: 'text-bad',
};

function StateIcon({ state }: { state: LinkState }) {
  if (state === 'live') return <Radio aria-hidden className="size-3.5" />;
  if (state === 'connecting' || state === 'reconnecting') {
    return <Loader2 aria-hidden className="size-3.5 animate-spin" />;
  }
  if (state === 'unauthorized') return <X aria-hidden className="size-3.5" />;
  if (state === 'unreachable') return <WifiOff aria-hidden className="size-3.5" />;
  return <CircleDot aria-hidden className="size-3.5" />;
}

export function LinkStatusPill({ className }: { className?: string }) {
  const state = useConsoleStore((store) => store.linkState);
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border border-line-soft bg-page px-2.5 py-1 text-xs font-medium',
        TONE[state],
        className,
      )}
    >
      <StateIcon state={state} />
      {LABELS[state]}
    </span>
  );
}

export function LinkStateNote() {
  const state = useConsoleStore((store) => store.linkState);
  if (state === 'live') {
    return (
      <p className="flex items-center gap-1 text-xs text-ink-subtle">
        <Check aria-hidden className="size-3.5 text-ok" /> Live log connected, polling active.
      </p>
    );
  }
  if (state === 'degraded' || state === 'reconnecting') {
    return (
      <p className="flex items-center gap-1 text-xs text-warn">
        <PlugZap aria-hidden className="size-3.5" /> Live log paused, polling still updating.
      </p>
    );
  }
  if (state === 'unauthorized') {
    return (
      <p className="flex items-center gap-1 text-xs text-bad">
        <X aria-hidden className="size-3.5" /> Admin plane rejected the token. Set a valid admin token.
      </p>
    );
  }
  if (state === 'unreachable') {
    return (
      <p className="flex items-center gap-1 text-xs text-bad">
        <WifiOff aria-hidden className="size-3.5" /> Admin plane unreachable.
      </p>
    );
  }
  return <p className="text-xs text-ink-subtle">Connecting to the admin plane…</p>;
}
