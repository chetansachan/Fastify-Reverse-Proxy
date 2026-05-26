import * as Slider from '@radix-ui/react-slider';
import { useId } from 'react';

export function RangeSlider({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  unit,
  disabled,
  format,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  unit: string;
  disabled?: boolean;
  format?: (value: number) => string;
}) {
  const id = useId();
  const display = format ? format(value) : `${value}${unit}`;

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-4">
        <label htmlFor={id} className="text-xs font-semibold uppercase tracking-wider text-[#9a9390]">
          {label}
        </label>
        <output htmlFor={id} className="num text-xs font-mono font-medium text-[#f0e3de]">
          {display}
        </output>
      </div>
      <Slider.Root
        id={id}
        value={[value]}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onValueChange={([next]) => {
          if (next !== undefined) onChange(next);
        }}
        aria-valuetext={display}
        className="relative flex h-6 w-full touch-none items-center disabled:opacity-40"
      >
        <Slider.Track className="relative h-2 w-full grow rounded-md bg-[#252322]">
          <Slider.Range className="absolute h-full rounded-md bg-[#ff5e1f]" />
        </Slider.Track>
        <Slider.Thumb className="block size-5 rounded-full border-2 border-[#ff5e1f] bg-white shadow-md transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff5e1f] cursor-grab active:cursor-grabbing" />
      </Slider.Root>
    </div>
  );
}
