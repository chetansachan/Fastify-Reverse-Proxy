import { forwardRef, useId, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

const FIELD_BASE =
  'w-full rounded-sm border border-[#f0e3de]/20 bg-[#151414] px-3.5 py-2.5 text-sm text-[#f0e3de] placeholder:text-[#9a9390]/70 ' +
  'transition-all duration-100 hover:border-[#f0e3de]/40 focus:border-[#ff5e1f] ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff5e1f] ' +
  'disabled:cursor-not-allowed disabled:bg-[#0a0a0a] disabled:opacity-50 disabled:border-[#f0e3de]/10 ' +
  'aria-invalid:border-red-500 aria-invalid:ring-1 aria-invalid:ring-red-500';

export interface FieldProps {
  label: string;
  hint?: string;
  error?: string;
  hideLabel?: boolean;
}

function FieldMessages({ hint, error, describedBy }: { hint?: string; error?: string; describedBy: string }) {
  if (!hint && !error) return null;
  return (
    <p id={describedBy} className={cn('mt-1.5 text-xs', error ? 'text-red-400 font-medium' : 'text-[#9a9390]')}>
      {error ?? hint}
    </p>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement>, FieldProps {}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, hideLabel, className, id, ...props },
  ref,
) {
  const generated = useId();
  const inputId = id ?? generated;
  const describedBy = `${inputId}-description`;

  return (
    <div className="w-full">
      <label
        htmlFor={inputId}
        className={cn('mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#9a9390]', hideLabel && 'sr-only')}
      >
        {label}
      </label>
      <input
        ref={ref}
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={hint || error ? describedBy : undefined}
        className={cn(FIELD_BASE, className)}
        {...props}
      />
      <FieldMessages hint={hint} error={error} describedBy={describedBy} />
    </div>
  );
});

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement>, FieldProps {}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, hint, error, hideLabel, className, id, ...props },
  ref,
) {
  const generated = useId();
  const textareaId = id ?? generated;
  const describedBy = `${textareaId}-description`;

  return (
    <div className="w-full">
      <label
        htmlFor={textareaId}
        className={cn('mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#9a9390]', hideLabel && 'sr-only')}
      >
        {label}
      </label>
      <textarea
        ref={ref}
        id={textareaId}
        aria-invalid={error ? true : undefined}
        aria-describedby={hint || error ? describedBy : undefined}
        className={cn(FIELD_BASE, 'mono min-h-24 resize-y', className)}
        {...props}
      />
      <FieldMessages hint={hint} error={error} describedBy={describedBy} />
    </div>
  );
});

export interface SelectProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  hint?: string;
  error?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
}

export function Select({ label, value, onChange, options, hint, error, id, disabled, className }: SelectProps) {
  const generated = useId();
  const selectId = id ?? generated;
  const describedBy = `${selectId}-description`;

  return (
    <div className="w-full">
      <label htmlFor={selectId} className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#9a9390]">
        {label}
      </label>
      <select
        id={selectId}
        value={value}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={hint || error ? describedBy : undefined}
        onChange={(event) => onChange(event.target.value)}
        className={cn(FIELD_BASE, 'appearance-none pr-8 cursor-pointer', className)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} className="bg-[#151414] text-[#f0e3de]">
            {option.label}
          </option>
        ))}
      </select>
      <FieldMessages hint={hint} error={error} describedBy={describedBy} />
    </div>
  );
}
