// [fastify-proxy]: draft implementation v1
import { useEffect, useRef } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { chartColors } from '../../lib/chart-colors';

export interface TimeSeries {
  label: string;
  values: number[];
}

export function TimeSeriesChart({
  title,
  timestamps,
  series,
  unit,
  height = 180,
}: {
  title: string;
  timestamps: number[];
  series: TimeSeries[];
  unit: string;
  height?: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const labelsKey = series.map((entry) => entry.label).join('|');

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const colors = chartColors();
    const labels = labelsKey.split('|');

    const instance = new uPlot(
      {
        width: element.clientWidth || 600,
        height,
        padding: [8, 8, 8, 8],
        legend: { show: false },
        cursor: { show: true },
        scales: { x: { time: true }, y: { auto: true } },
        axes: [
          {
            stroke: '#a39d99',
            grid: { stroke: 'rgba(240, 227, 222, 0.08)' },
            ticks: { stroke: 'rgba(240, 227, 222, 0.2)' },
            font: '11px "STK Bureau Sans", sans-serif',
          },
          {
            stroke: '#a39d99',
            grid: { stroke: 'rgba(240, 227, 222, 0.08)' },
            ticks: { stroke: 'rgba(240, 227, 222, 0.2)' },
            font: '11px "STK Bureau Sans", sans-serif',
            size: 42,
          },
        ],
        series: [
          {},
          ...labels.map((label, index) => ({
            label,
            stroke: colors[(index + 1) % colors.length],
            width: 2,
            points: { show: false },
            value: (_self: uPlot, raw: number | null) =>
              raw === null || raw === undefined ? '—' : `${Number(raw).toFixed(1)} ${unit}`,
          })),
        ],
      },
      [timestamps, ...series.map((entry) => entry.values)] as uPlot.AlignedData,
      element,
    );

    plot.current = instance;
    const observer = new ResizeObserver(() => {
      instance.setSize({ width: element.clientWidth || 600, height });
    });
    observer.observe(element);

    return () => {
      observer.disconnect();
      instance.destroy();
      plot.current = null;
    };
  }, [labelsKey, height, unit]);

  useEffect(() => {
    plot.current?.setData([timestamps, ...series.map((entry) => entry.values)] as uPlot.AlignedData);
  }, [timestamps, series, labelsKey]);

  return (
    <figure>
      <figcaption className="sr-only">{title}</figcaption>
      <div ref={container} aria-hidden="true" />
    </figure>
  );
}
