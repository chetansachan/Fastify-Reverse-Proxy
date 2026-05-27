import { useState } from 'react';
import { formatTime } from '../../lib/format';
import { TimeSeriesChart, type TimeSeries } from './time-series';
import { TabsView } from '../ui/tabs';

export function ChartPanel({
  title,
  description,
  unit,
  timestamps,
  series,
}: {
  title: string;
  description: string;
  unit: string;
  timestamps: number[];
  series: TimeSeries[];
}) {
  const [view, setView] = useState('chart');

  const chart = <TimeSeriesChart title={title} timestamps={timestamps} series={series} unit={unit} />;

  const table = (
    <div className="max-h-64 overflow-auto rounded-xs border border-line-soft scroll-region">
      <table className="w-full text-left text-xs">
        <caption className="sr-only">{title} as a table</caption>
        <thead className="sticky top-0 bg-panel">
          <tr>
            <th scope="col" className="px-2 py-1 font-medium">
              Time
            </th>
            {series.map((entry) => (
              <th key={entry.label} scope="col" className="px-2 py-1 font-medium">
                {entry.label} ({unit})
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {timestamps.map((timestamp, index) => (
            <tr key={timestamp} className="border-t border-line-soft">
              <th scope="row" className="px-2 py-1 font-normal text-ink-subtle">
                {formatTime(timestamp)}
              </th>
              {series.map((entry) => (
                <td key={entry.label} className="num px-2 py-1">
                  {(entry.values[index] ?? 0).toFixed(1)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <section className="rounded-sm border border-[#f0e3de]/15 bg-[#141312] p-4.5 shadow-xl transition-all duration-100 hover:border-[#ff5e1f]/30 hover:bg-[#181615]">
      <div className="mb-3.5 flex flex-wrap items-start justify-between gap-2 border-b border-[#f0e3de]/10 pb-2.5">
        <div>
          <h3 className="text-sm font-bold text-white tracking-wide">{title}</h3>
          <p className="text-xs text-[#a39d99] mt-0.5">{description}</p>
        </div>
      </div>
      <TabsView
        value={view}
        onChange={setView}
        tabs={[
          { value: 'chart', label: 'Chart', content: chart },
          { value: 'table', label: 'Table', content: table },
        ]}
      />
    </section>
  );
}
