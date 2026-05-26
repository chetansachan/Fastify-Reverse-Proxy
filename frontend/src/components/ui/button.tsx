import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'inverse';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  hasError?: boolean;
}

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-[#ff5e1f] text-white hover:bg-[#ff7740] active:bg-[#e04b12] shadow-sm',
  secondary:
    'border border-[#f0e3de]/20 bg-[#151414] text-[#f0e3de] hover:bg-[#191817] hover:border-[#ff5e1f]/60 hover:text-white active:bg-[#201f1e]',
  ghost:
    'bg-transparent text-[#f0e3de] hover:bg-[#151414] hover:text-white active:bg-[#191817]',
  danger:
    'bg-red-600 text-white hover:bg-red-500 active:bg-red-700 shadow-sm',
  inverse:
    'bg-[#f0e3de] text-black hover:bg-white active:bg-[#e2d5cf]',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5 rounded-sm',
  md: 'h-10 px-4 text-sm gap-2 rounded-sm',
  lg: 'h-12 px-6 text-base gap-2.5 rounded-md font-semibold',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    className,
    variant = 'primary',
    size = 'md',
    loading = false,
    hasError = false,
    disabled,
    children,
    ...props
  },
  ref,
) {
  const isDisabled = disabled || loading;

  return (
    <button
      ref={ref}
      type={props.type ?? 'button'}
      aria-busy={loading || undefined}
      aria-disabled={isDisabled || undefined}
      disabled={isDisabled}
      className={cn(
        'inline-flex items-center justify-center font-medium select-none',
        'transition-all duration-100 ease-out cursor-pointer',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff5e1f]',
        'disabled:cursor-not-allowed disabled:opacity-40 disabled:pointer-events-none',
        'active:scale-[0.98]',
        hasError && 'ring-2 ring-red-500 border-red-500',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    >
      {loading ? <Loader2 aria-hidden className="size-4 animate-spin shrink-0" /> : null}
      {children}
    </button>
  );
});
