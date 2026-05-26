// [fastify-proxy]: draft implementation v1
import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { announce } from '../../lib/announcer';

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
      className={`inline-flex items-center gap-1 rounded-xs px-1.5 py-1 text-xs text-ink-subtle hover:bg-panel ${className ?? ''}`}
      aria-label={`${label}: ${value}`}
    >
      {copied ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
      {copied ? 'Copied' : label}
    </button>
  );
}
