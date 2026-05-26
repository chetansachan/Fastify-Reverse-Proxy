import * as Switch from '@radix-ui/react-switch';
import { useId } from 'react';

export function Toggle({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4">
      <label htmlFor={id} className="text-sm font-medium text-[#f0e3de] cursor-pointer">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <span className="text-xs text-[#9a9390]" aria-hidden>
          {checked ? 'On' : 'Off'}
        </span>
        <Switch.Root
          id={id}
          checked={checked}
          onCheckedChange={onChange}
          disabled={disabled}
          className="relative h-6 w-11 rounded-md bg-[#252322] border border-[#f0e3de]/20 transition-colors duration-100 data-[state=checked]:bg-[#ff5e1f] data-[state=checked]:border-[#ff5e1f] disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff5e1f]"
        >
          <Switch.Thumb className="block size-5 translate-x-0.5 rounded-full bg-white transition-transform duration-100 data-[state=checked]:translate-x-[20px] shadow-sm" />
        </Switch.Root>
      </div>
    </div>
  );
}
