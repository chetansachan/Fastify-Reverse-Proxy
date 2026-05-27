// [fastify-proxy]: draft implementation v1
import type { CircuitTransition } from '../../admin/types';
import { formatClock, shortUrl } from '../../lib/format';
import { cn } from '../../lib/cn';

const STATES = [
  {
    id: 'closed',
    title: 'Closed',
    body: 'Traffic flows. A rolling window counts failures.',
  },
  {
    id: 'open',
    title: 'Open',
    body: 'Calls fail fast with 503. A cool-down runs.',
  },
  {
    id: 'half_open',
    title: 'Half-open',
    body: 'A few probes test recovery.',
  },
] as const;

export function CircuitStateDiagram({
  current,
  transitions,
  instance,
}: {
  current: string | null;
  transitions: CircuitTransition[];
  instance: string | null;
}) {
  const relevant = instance
    ? transitions.filter((transition) => transition.instance === instance && transition.kind === 'circuit')
    : [];

  return (
    <div>
      <div className="grid gap-3 md:grid-cols-3">
        {STATES.map((state, index) => {
          const active = current === state.id;
          return (
            <div
              key={state.id}
              className={cn(
                'relative rounded-sm border p-4',
                active ? 'border-2 border-ink bg-page' : 'border-line-soft bg-panel',
              )}
            >
              {active ? (
                <span className="absolute right-3 top-3 rounded-md bg-ink px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-page">
                  Current
                </span>
              ) : null}
              <p className="text-sm font-semibold text-ink">{state.title}</p>
              <p className="mt-1 text-xs text-ink-subtle">{state.body}</p>
              {index < STATES.length - 1 ? (
                <p className="mt-3 text-[11px] text-ink-subtle" aria-hidden>
                  ↓ {index === 0 ? 'failure rate ≥ threshold' : 'cool-down elapsed'}
                </p>
              ) : null}
              {index === STATES.length - 1 ? (
                <p className="mt-3 text-[11px] text-ink-subtle" aria-hidden>
                  ↓ probes succeed → Closed · any probe fails → Open
                </p>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="mt-4">
        <h4 className="text-xs font-medium text-ink-subtle">Transition timeline</h4>
        {relevant.length === 0 ? (
          <p className="mt-1 text-xs text-ink-subtle">
            {instance ? 'No circuit transitions observed for this instance yet.' : 'Select an instance to see its transitions.'}
          </p>
        ) : (
          <ol className="mt-2 space-y-1">
            {relevant.slice(0, 6).map((transition) => (
              <li key={transition.id} className="mono flex flex-wrap gap-2 text-xs text-ink">
                <span className="text-ink-subtle">{formatClock(transition.at)}</span>
                <span>{shortUrl(transition.instance)}</span>
                <span>
                  {transition.from} → {transition.to}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
