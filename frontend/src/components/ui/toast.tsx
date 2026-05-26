// [fastify-proxy]: draft implementation v1
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { cn } from '../../lib/cn';
import { useConsoleStore, type Toast } from '../../admin/store';

function toneIcon(toast: Toast) {
  if (toast.tone === 'ok') return <CircleCheck aria-hidden className="size-4 text-ok" />;
  if (toast.tone === 'bad') return <CircleAlert aria-hidden className="size-4 text-bad" />;
  if (toast.tone === 'warn') return <CircleAlert aria-hidden className="size-4 text-warn" />;
  return <Info aria-hidden className="size-4 text-ink-subtle" />;
}

export function Toaster() {
  const toasts = useConsoleStore((state) => state.toasts);
  const dismiss = useConsoleStore((state) => state.dismissToast);

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(92vw,24rem)] flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.tone === 'bad' ? 'alert' : 'status'}
          className={cn(
            'pointer-events-auto flex items-start gap-3 rounded-sm border bg-page p-3 shadow-[var(--shadow-drawer)]',
            toast.tone === 'bad' ? 'border-bad/40' : 'border-line-soft',
          )}
        >
          {toneIcon(toast)}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-ink">{toast.title}</p>
            {toast.message ? <p className="mt-0.5 text-xs text-ink-subtle">{toast.message}</p> : null}
          </div>
          <button
            type="button"
            onClick={() => dismiss(toast.id)}
            className="rounded-xs p-1 text-ink-subtle hover:bg-panel"
            aria-label="Dismiss notification"
          >
            <X aria-hidden className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
