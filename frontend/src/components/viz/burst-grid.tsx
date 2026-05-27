// [fastify-proxy]: draft implementation v1
import { useMemo, useRef, useState } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import type { LabResponse } from '../../lab/types';
import { cn } from '../../lib/cn';
import { TabsView } from '../ui/tabs';

function cellTone(status: number): string {
  if (status === 0) return 'border-bad/40 bg-bad-bg text-bad';
  if (status < 300) return 'border-ok/30 bg-ok-bg text-ok';
  if (status < 400) return 'border-accent bg-accent-soft text-ink';
  if (status < 500) return 'border-warn/30 bg-warn-bg text-warn';
  return 'border-bad/40 bg-bad-bg text-bad';
}

export function BurstGrid({
  responses,
  onSelect,
  selectedId,
}: {
  responses: LabResponse[];
  onSelect: (response: LabResponse) => void;
  selectedId: string | null;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [view, setView] = useState('grid');
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const summary = useMemo(() => {
    const counts = new Map<number, number>();
    for (const response of responses) {
      counts.set(response.status, (counts.get(response.status) ?? 0) + 1);
    }
    return [...counts.entries()].sort(([a], [b]) => a - b);
  }, [responses]);

  if (responses.length === 0) {
    return null;
  }

  const move = (next: number) => {
    const clamped = Math.max(0, Math.min(responses.length - 1, next));
    setActiveIndex(clamped);
    refs.current[clamped]?.focus();
  };

  const grid = (
    <div
      role="grid"
      tabIndex={-1}
      aria-label="Burst responses"
      className="grid grid-cols-[repeat(auto-fill,minmax(3.25rem,1fr))] gap-1"
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
          event.preventDefault();
          move(activeIndex + 1);
        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
          event.preventDefault();
          move(activeIndex - 1);
        } else if (event.key === 'Home') {
          event.preventDefault();
          move(0);
        } else if (event.key === 'End') {
          event.preventDefault();
          move(responses.length - 1);
        }
      }}
    >
      {responses.map((response, index) => (
        <button
          key={response.id}
          ref={(element) => {
            refs.current[index] = element;
          }}
          type="button"
          role="gridcell"
          tabIndex={index === activeIndex ? 0 : -1}
          aria-label={`Request ${index + 1}: ${response.status || 'network error'}, ${Math.round(response.durationMs)} milliseconds`}
          aria-selected={response.id === selectedId}
          onClick={() => {
            setActiveIndex(index);
            onSelect(response);
          }}
          className={cn(
            'num flex h-9 items-center justify-center rounded-xs border text-xs font-medium transition-colors duration-150',
            cellTone(response.status),
            response.id === selectedId && 'ring-2 ring-ink ring-offset-1',
          )}
        >
          {response.status || 'ERR'}
        </button>
      ))}
    </div>
  );

  const table = (
    <div className="max-h-64 overflow-auto rounded-xs border border-line-soft">
      <table className="w-full text-left text-xs">
        <caption className="sr-only">Burst responses table</caption>
        <thead className="sticky top-0 bg-panel">
          <tr>
            <th scope="col" className="px-2 py-1 font-medium">#</th>
            <th scope="col" className="px-2 py-1 font-medium">Status</th>
            <th scope="col" className="px-2 py-1 font-medium">Duration</th>
            <th scope="col" className="px-2 py-1 font-medium">Cache</th>
          </tr>
        </thead>
        <tbody>
          {responses.map((response, index) => (
            <tr key={response.id} className="border-t border-line-soft">
              <td className="px-2 py-1 num">{index + 1}</td>
              <td className="px-2 py-1 num">{response.status || 'ERR'}</td>
              <td className="px-2 py-1 num">{Math.round(response.durationMs)} ms</td>
              <td className="px-2 py-1">{response.headers['x-cache'] ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <section className="rounded-sm border border-line-soft bg-page p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
          <ArrowRightLeft aria-hidden className="size-4" /> Burst result
        </h3>
        <p className="text-xs text-ink-subtle">
          {responses.length} requests ·{' '}
          {summary.map(([status, count]) => `${count}×${status || 'ERR'}`).join(', ')}
        </p>
      </div>
      <TabsView
        value={view}
        onChange={setView}
        tabs={[
          { value: 'grid', label: 'Grid', content: grid },
          { value: 'table', label: 'Table', content: table },
        ]}
      />
    </section>
  );
}
