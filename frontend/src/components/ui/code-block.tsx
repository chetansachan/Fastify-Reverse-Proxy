import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { announce } from '../../lib/announcer';

/**
 * A command or snippet with a copy button. Darker than a card on purpose: it
 * reads as "type this in a terminal", which is different from the page.
 */
export function CodeBlock({ code, caption }: { code: string; caption?: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      announce('Command copied to clipboard');
      window.setTimeout(() => setCopied(false), 1_600);
    } catch {
      announce('Clipboard access was denied');
    }
  };

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-page text-ink">
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-1.5">
        <span className="label-caps text-ink-faint">{caption ?? 'Terminal'}</span>
        <button
          type="button"
          onClick={() => {
            void copy();
          }}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs text-ink-soft transition-colors hover:bg-card-raised hover:text-ink"
        >
          {copied ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="mono overflow-x-auto px-4 py-3 text-[13px] leading-6">{code}</pre>
    </div>
  );
}
