import {
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  redirect,
  type RouterHistory,
} from '@tanstack/react-router';
import { RootLayout } from './layouts/root-layout';
import { AppLayout } from './layouts/app-layout';
import { TracePage } from '../pages/trace';
import { StartHerePage } from '../pages/start-here';
import { LabPage } from '../pages/try-request';
import { LiveTrafficPage } from '../pages/live-traffic';
import { ServicesPage } from '../pages/services';
import { SettingsPage } from '../pages/settings';

function NotFoundPage() {
  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-xl flex-col items-start justify-center gap-4 px-6">
      <p className="label-caps">404</p>
      <h1 className="text-3xl font-semibold text-ink">There is no page here</h1>
      <p className="text-base text-ink-soft">
        This address is not part of the console. (The gateway returns its own 404 for unknown API paths.)
      </p>
      <Link to="/" className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-on-brand hover:bg-brand-hover">
        Back to the trace
      </Link>
    </main>
  );
}

const rootRoute = createRootRoute({ component: RootLayout, notFoundComponent: NotFoundPage });

const appRoute = createRoute({ getParentRoute: () => rootRoute, id: 'app', component: AppLayout });

const traceRoute = createRoute({ getParentRoute: () => appRoute, path: '/', component: TracePage });
const startRoute = createRoute({ getParentRoute: () => appRoute, path: '/start', component: StartHerePage });
const labRoute = createRoute({ getParentRoute: () => appRoute, path: '/lab', component: LabPage });
const trafficRoute = createRoute({ getParentRoute: () => appRoute, path: '/traffic', component: LiveTrafficPage });
const servicesRoute = createRoute({ getParentRoute: () => appRoute, path: '/services', component: ServicesPage });
const settingsRoute = createRoute({ getParentRoute: () => appRoute, path: '/settings', component: SettingsPage });

/**
 * The console used to have ten pages with jargon names, and one page called
 * "Try a request". Old links still work: each one forwards to the page that
 * now holds the same information.
 */
const LEGACY_REDIRECTS = [
  ['/try', '/'],
  ['/ops', '/traffic'],
  ['/ops/logs', '/traffic'],
  ['/ops/metrics', '/traffic'],
  ['/ops/upstreams', '/services'],
  ['/chaos', '/services'],
  ['/ops/routes', '/settings'],
  ['/ops/cache', '/settings'],
  ['/config', '/settings'],
] as const;

const legacyRoutes = LEGACY_REDIRECTS.map(([path, to]) =>
  createRoute({
    getParentRoute: () => appRoute,
    path,
    beforeLoad: () => {
      throw redirect({ to, replace: true });
    },
  }),
);

export const routeTree = rootRoute.addChildren([
  appRoute.addChildren([
    traceRoute,
    startRoute,
    labRoute,
    trafficRoute,
    servicesRoute,
    settingsRoute,
    ...legacyRoutes,
  ]),
]);

export function createAppRouter(history: RouterHistory = createBrowserHistory()) {
  return createRouter({
    routeTree,
    history,
    defaultPreload: 'intent',
    scrollRestoration: true,
  });
}

export const router = createAppRouter();

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
