import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { announce } from '../../lib/announcer';
import { cn } from '../../lib/cn';

export function CopyButton({
  value,
  label = 'Copy',
  className,
}: {
  value: string;
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      announce(`${label} copied to clipboard`);
      window.setTimeout(() => setCopied(false), 1_600);
    } catch {
      announce('Clipboard access was denied');
    }
  };

  return (
    <button
      type="button"
      onClick={() => {
        void copy();
      }}
      className={cn(
        'inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-sm text-ink-soft transition-colors hover:bg-page hover:text-ink',
        className,
      )}
      aria-label={`${label}: ${value}`}
    >
      {copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
      {copied ? 'Copied' : label}
    </button>
  );
}
