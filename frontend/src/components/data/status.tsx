import { AlertTriangle, Check, HelpCircle, Minus, X } from 'lucide-react';
import { cn } from '../../lib/cn';
import type { CircuitState, InstanceHealth } from '../../admin/types';
import { Badge } from '../ui/badge';

export function HealthStatus({
  health,
  stale = false,
  detail,
}: {
  health: InstanceHealth;
  stale?: boolean;
  detail?: string;
}) {
  if (stale) {
    return (
      <Badge tone="neutral">
        <HelpCircle aria-hidden className="size-3.5" />
        Status unknown
        {detail ? <span className="font-normal">· {detail}</span> : null}
      </Badge>
    );
  }

  if (health === 'healthy') {
    return (
      <Badge tone="ok">
        <Check aria-hidden className="size-3.5" /> Healthy
      </Badge>
    );
  }
  if (health === 'unhealthy') {
    return (
      <Badge tone="bad">
        <X aria-hidden className="size-3.5" /> Unhealthy
      </Badge>
    );
  }
  return (
    <Badge tone="neutral">
      <HelpCircle aria-hidden className="size-3.5" /> Unknown
    </Badge>
  );
}

export function CircuitStatus({ circuit }: { circuit: string }) {
  const value = circuit as CircuitState;
  if (value === 'closed') {
    return (
      <Badge tone="ok">
        <Check aria-hidden className="size-3.5" /> Closed
      </Badge>
    );
  }
  if (value === 'open') {
    return (
      <Badge tone="bad">
        <X aria-hidden className="size-3.5" /> Open
      </Badge>
    );
  }
  if (value === 'half_open') {
    return (
      <Badge tone="warn">
        <AlertTriangle aria-hidden className="size-3.5" /> Half-open
      </Badge>
    );
  }
  return (
    <Badge tone="neutral">
      <Minus aria-hidden className="size-3.5" /> {circuit}
    </Badge>
  );
}

export function StatusBadge({ status }: { status: 'ok' | 'degraded' | 'down' }) {
  return <UpstreamStatus status={status} />;
}

export function UpstreamStatus({ status }: { status: 'ok' | 'degraded' | 'down' }) {
  if (status === 'ok') {
    return (
      <Badge tone="ok">
        <Check aria-hidden className="size-3.5" /> OK
      </Badge>
    );
  }
  if (status === 'degraded') {
    return (
      <Badge tone="warn">
        <AlertTriangle aria-hidden className="size-3.5" /> Degraded
      </Badge>
    );
  }
  return (
    <Badge tone="bad">
      <X aria-hidden className="size-3.5" /> Down
    </Badge>
  );
}

export function ToneDot({ tone }: { tone: 'ok' | 'warn' | 'bad' | 'neutral' }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-block size-2 rounded-full',
        tone === 'ok' && 'bg-ok',
        tone === 'warn' && 'bg-warn',
        tone === 'bad' && 'bg-bad',
        tone === 'neutral' && 'bg-line-soft',
      )}
    />
  );
}
