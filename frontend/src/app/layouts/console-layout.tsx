// [fastify-proxy]: draft implementation v1
import { useState } from 'react';
import { Link, Outlet, useRouterState } from '@tanstack/react-router';
import {
  Activity,
  Boxes,
  FlaskConical,
  Gauge,
  LayoutDashboard,
  Route as RouteIcon,
  ScrollText,
  Settings,
  ShieldCheck,
  Waves,
  ArrowLeft,
  Network,
} from 'lucide-react';
import { useAdminEventStream } from '../../admin/hooks';
import { cn } from '../../lib/cn';
import { ConnectionDialog } from '../../components/nav/connection-dialog';
import { LinkStateNote, LinkStatusPill } from '../../components/nav/link-status';

const NAV = [
  {
    label: 'Interactive Lab',
    items: [{ to: '/lab', label: 'Request Lab', icon: FlaskConical }],
  },
  {
    label: 'Live operations',
    items: [
      { to: '/ops', label: 'Overview', icon: LayoutDashboard },
      { to: '/ops/upstreams', label: 'Upstreams', icon: Boxes },
      { to: '/ops/logs', label: 'Request log', icon: ScrollText },
      { to: '/ops/metrics', label: 'Metrics', icon: Gauge },
      { to: '/ops/routes', label: 'Routes', icon: RouteIcon },
      { to: '/ops/cache', label: 'Cache', icon: Waves },
    ],
  },
  {
    label: 'Resilience & Config',
    items: [
      { to: '/chaos', label: 'Chaos Lab', icon: Activity },
      { to: '/config', label: 'Config Explorer', icon: Settings },
    ],
  },
];

export function ConsoleLayout() {
  useAdminEventStream();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [mobileOpen, setMobileOpen] = useState(false);

  const isActive = (to: string) => (to === '/ops' ? pathname === '/ops' : pathname === to || pathname.startsWith(`${to}/`));

  return (
    <div className="min-h-screen bg-black text-[#f0e3de] lg:grid lg:grid-cols-[17rem_1fr]">
      <aside className="border-b border-[#f0e3de]/15 bg-[#141312] lg:sticky lg:top-0 lg:h-screen lg:border-b-0 lg:border-r">
        {/* Top Logo Bar */}
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-[#f0e3de]/10">
          <Link to="/" className="flex items-center gap-2.5 text-base font-bold text-white hover:text-[#ff5e1f] transition-colors">
            <span className="flex size-7 items-center justify-center rounded-xs bg-[#ff5e1f] text-white shadow-sm glow-orange">
              <Network aria-hidden className="size-4" />
            </span>
            <div className="flex items-baseline gap-1.5">
              <span className="text-base font-extrabold tracking-tight text-white">Reverse Proxy</span>
              <span className="rounded-xs bg-[#ff5e1f]/20 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-[#ff854d] border border-[#ff5e1f]/30">
                Console
              </span>
            </div>
          </Link>
          <button
            type="button"
            className="rounded-sm border border-[#f0e3de]/20 bg-[#181615] px-2.5 py-1 text-xs text-[#f0e3de] lg:hidden"
            aria-expanded={mobileOpen}
            aria-controls="console-nav"
            onClick={() => setMobileOpen((open) => !open)}
          >
            {mobileOpen ? 'Close' : 'Menu'}
          </button>
        </div>

        {/* Live Status Subheader */}
        <div className="hidden items-center justify-between px-4 py-2.5 border-b border-[#f0e3de]/10 bg-[#100f0f] lg:flex">
          <LinkStatusPill />
          <span className="text-[11px] font-mono text-[#a39d99]">fastify:8080</span>
        </div>

        {/* Navigation */}
        <nav
          id="console-nav"
          aria-label="Console"
          className={cn('px-3 pb-6 pt-3', mobileOpen ? 'block' : 'hidden lg:block')}
        >
          <div className="mb-4 px-2">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#a39d99] hover:text-[#ff5e1f] transition-colors"
            >
              <ArrowLeft aria-hidden className="size-3.5 text-[#ff5e1f]" />
              Architecture Guide
            </Link>
          </div>

          {NAV.map((group) => (
            <div key={group.label} className="mt-4">
              <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-[#a39d99]/90">
                {group.label}
              </p>
              <ul className="mt-1.5 space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = isActive(item.to);
                  return (
                    <li key={item.to}>
                      <Link
                        to={item.to}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'flex items-center gap-2.5 rounded-sm px-3 py-2 text-xs font-semibold transition-all duration-100',
                          active
                            ? 'bg-[#ff5e1f]/20 text-[#ff854d] border border-[#ff5e1f]/40 shadow-sm'
                            : 'text-[#e2dedb] hover:bg-[#191817] hover:text-white',
                        )}
                        onClick={() => setMobileOpen(false)}
                      >
                        <Icon aria-hidden className="size-4 shrink-0 text-[#ff5e1f]" />
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}

          <div className="mt-6 border-t border-[#f0e3de]/10 px-2 pt-4">
            <ConnectionDialog />
            <div className="mt-2.5">
              <LinkStateNote />
            </div>
          </div>
        </nav>
      </aside>

      <div className="min-w-0 bg-black">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0e3de]/15 bg-[#141312] px-4 py-3 lg:hidden">
          <LinkStatusPill />
          <Link to="/" className="text-xs text-[#ff5e1f] underline">
            Architecture Guide
          </Link>
        </div>
        <main id="main" className="mx-auto w-full max-w-[94rem] px-4 py-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
