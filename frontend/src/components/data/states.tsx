import type { ReactNode } from 'react';

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon?: ReactNode;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-sm border border-dashed border-line-soft bg-panel px-6 py-10 text-center">
      {icon ? <div className="text-ink-subtle">{icon}</div> : null}
      <p className="text-sm font-medium text-ink">{title}</p>
      {body ? <p className="max-w-sm text-xs text-ink-subtle">{body}</p> : null}
      {action}
    </div>
  );
}

export function ErrorState({
  title = 'Could not load this view',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="rounded-sm border border-bad/30 bg-bad-bg p-4">
      <p className="text-sm font-medium text-bad">{title}</p>
      <p className="mt-1 text-xs text-ink-subtle">{message}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 h-8 rounded-md border border-line-soft bg-page px-3 text-xs hover:bg-panel"
        >
          Retry
        </button>
      ) : null}
    </div>
  );
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2" aria-hidden>
      {Array.from({ length: rows }, (_value, index) => (
        <div key={index} className="h-10 animate-pulse rounded-xs bg-panel" />
      ))}
    </div>
  );
}
