import { forwardRef, useId, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

const FIELD_BASE =
  'w-full rounded-lg border border-line-strong bg-page px-3 py-2 text-base text-ink placeholder:text-ink-faint ' +
  'transition-colors hover:border-ink-faint focus:border-brand ' +
  'disabled:cursor-not-allowed disabled:bg-card disabled:text-ink-faint ' +
  'aria-invalid:border-bad';

export interface FieldProps {
  label: string;
  hint?: string;
  error?: string;
  hideLabel?: boolean;
}

function FieldMessages({ hint, error, describedBy }: { hint?: string; error?: string; describedBy: string }) {
  if (!hint && !error) return null;
  return (
    <p id={describedBy} className={cn('mt-1.5 text-sm', error ? 'font-medium text-bad' : 'text-ink-faint')}>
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
        className={cn('mb-1.5 block text-sm font-medium text-ink-soft', hideLabel && 'sr-only')}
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
        className={cn('mb-1.5 block text-sm font-medium text-ink-soft', hideLabel && 'sr-only')}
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
  hideLabel?: boolean;
}

export function Select({
  label,
  value,
  onChange,
  options,
  hint,
  error,
  id,
  disabled,
  className,
  hideLabel,
}: SelectProps) {
  const generated = useId();
  const selectId = id ?? generated;
  const describedBy = `${selectId}-description`;

  return (
    <div className="w-full">
      <label
        htmlFor={selectId}
        className={cn('mb-1.5 block text-sm font-medium text-ink-soft', hideLabel && 'sr-only')}
      >
        {label}
      </label>
      <select
        id={selectId}
        value={value}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={hint || error ? describedBy : undefined}
        onChange={(event) => onChange(event.target.value)}
        className={cn(FIELD_BASE, 'cursor-pointer pr-8', className)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <FieldMessages hint={hint} error={error} describedBy={describedBy} />
    </div>
  );
}
