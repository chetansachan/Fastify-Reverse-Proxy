import { useEffect } from 'react';
import { Link, Outlet, useRouterState } from '@tanstack/react-router';
import { useAdminEventStream, useHealthQuery } from '../../admin/hooks';
import { cn } from '../../lib/cn';
import { AdminTokenDialog } from '../../components/nav/connection-dialog';

/**
 * Four pages, in the order a newcomer needs them: watch a request travel,
 * watch all of them, see what the gateway talks to, change the rules.
 */
const NAV = [
  { to: '/', label: 'Trace' },
  { to: '/traffic', label: 'Traffic' },
  { to: '/services', label: 'Services' },
  { to: '/settings', label: 'Settings' },
] as const;

/** Pages that are not in the top bar but still deserve their own document title. */
const OTHER_TITLES: Record<string, string> = {
  '/start': 'Start here',
  '/lab': 'Free-form lab',
};

export function AppLayout() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  // One admin SSE subscription for the whole console: the traffic page reads
  // the store this fills, and the header's link state stays accurate everywhere.
  useAdminEventStream();

  const isActive = (to: string) => (to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`));

  useEffect(() => {
    window.scrollTo({ top: 0 });
    const title = NAV.find((item) => isActive(item.to))?.label ?? OTHER_TITLES[pathname] ?? 'Trace';
    document.title = `${title} · Proxy Trace`;
  }, [pathname]);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-page/85 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-3 px-3 py-3.5 sm:gap-4 sm:px-6">
          <Link to="/" className="flex shrink-0 items-center gap-2.5 whitespace-nowrap">
            <span className="size-2.5 rounded-full bg-brand shadow-[0_0_14px_2px_rgba(79,240,189,0.65)]" aria-hidden />
            <span className="text-base font-semibold tracking-tight text-ink sm:text-[17px]">Proxy Trace</span>
          </Link>

          <nav aria-label="Pages" className="ml-auto">
            <ul className="flex items-center gap-0.5 sm:gap-2">
              {NAV.map((item) => {
                const active = isActive(item.to);
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'relative block whitespace-nowrap rounded-md px-2 py-1.5 text-sm transition-colors sm:px-2.5 sm:text-[15px]',
                        active ? 'text-ink' : 'text-ink-soft hover:text-ink',
                      )}
                    >
                      {item.label}
                      {active ? (
                        <span className="absolute inset-x-2 -bottom-[15px] h-px bg-brand sm:inset-x-2.5" aria-hidden />
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>

          <AdminTokenDialog />
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-16 pt-8 sm:px-6 sm:pt-10">
        <Outlet />
      </main>

      <StatusFooter />
    </div>
  );
}

/** The line at the bottom of every page: what you are looking at, and is it alive. */
function StatusFooter() {
  const health = useHealthQuery();
  const gateway = health.data?.status ?? (health.error ? 'down' : 'checking');
  const redis = health.data?.redis ?? (health.error ? 'down' : 'checking');

  return (
    <footer className="border-t border-line/70">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-5 text-[13px] text-ink-faint sm:px-6">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>Values measured from your gateway</span>
          <Link to="/start" className="text-ink-soft underline-offset-4 hover:text-brand hover:underline">
            What this is
          </Link>
          <Link to="/lab" className="text-ink-soft underline-offset-4 hover:text-brand hover:underline">
            Free-form lab
          </Link>
        </p>
        <p className="flex items-center gap-4">
          <FooterDot ok={gateway === 'ok'} label={`Gateway ${gateway === 'ok' ? 'ok' : gateway}`} />
          <FooterDot ok={redis === 'ok'} label={`Redis ${redis === 'ok' ? 'ok' : redis}`} />
        </p>
      </div>
    </footer>
  );
}

function FooterDot({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden
        className={cn('size-1.5 rounded-full', ok ? 'bg-brand' : 'bg-warn')}
        style={ok ? { boxShadow: '0 0 8px 1px rgba(79,240,189,0.7)' } : undefined}
      />
      {label}
    </span>
  );
}
