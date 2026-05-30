// [fastify-proxy]: draft implementation v1
import { createRootRoute, createRoute, createRouter, Link } from '@tanstack/react-router';
import { RootLayout } from './layouts/root-layout';
import { ConsoleLayout } from './layouts/console-layout';
import { HomePage } from '../pages/marketing/home';
import { LabPage } from '../pages/console/lab';
import { OverviewPage } from '../pages/console/overview';
import { UpstreamsPage } from '../pages/console/upstreams';
import { LogsPage } from '../pages/console/logs';
import { MetricsPage } from '../pages/console/metrics';
import { RoutesPage } from '../pages/console/routes';
import { CachePage } from '../pages/console/cache';
import { ChaosPage } from '../pages/console/chaos';
import { ConfigPage } from '../pages/console/config';

function NotFoundPage() {
  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-xl flex-col items-start justify-center gap-4 px-6">
      <p className="label">404</p>
      <h1 className="text-3xl font-semibold text-ink">There is no route here.</h1>
      <p className="text-sm text-ink-subtle">
        The gateway may return ROUTE_NOT_FOUND for unknown paths, but this console page really does not exist.
      </p>
      <Link to="/" className="rounded-md bg-ink px-4 py-2 text-sm text-page">
        Back to the console
      </Link>
    </main>
  );
}

interface LabSearch {
  method?: string;
  path?: string;
}

interface LogSearch {
  route?: string;
  status?: string;
  cache?: string;
  reqId?: string;
}

const rootRoute = createRootRoute({
  component: RootLayout,
  notFoundComponent: NotFoundPage,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: HomePage,
});

const consoleRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'console',
  component: ConsoleLayout,
});

const labRoute = createRoute({
  getParentRoute: () => consoleRoute,
  path: '/lab',
  validateSearch: (search: Record<string, unknown>): LabSearch => ({
    method: typeof search.method === 'string' ? search.method : undefined,
    path: typeof search.path === 'string' ? search.path : undefined,
  }),
  component: LabPage,
});

const overviewRoute = createRoute({
  getParentRoute: () => consoleRoute,
  path: '/ops',
  component: OverviewPage,
});

const upstreamsRoute = createRoute({
  getParentRoute: () => consoleRoute,
  path: '/ops/upstreams',
  component: UpstreamsPage,
});

const logsRoute = createRoute({
  getParentRoute: () => consoleRoute,
  path: '/ops/logs',
  validateSearch: (search: Record<string, unknown>): LogSearch => ({
    route: typeof search.route === 'string' ? search.route : undefined,
    status: typeof search.status === 'string' ? search.status : undefined,
    cache: typeof search.cache === 'string' ? search.cache : undefined,
    reqId: typeof search.reqId === 'string' ? search.reqId : undefined,
  }),
  component: LogsPage,
});

const metricsRoute = createRoute({
  getParentRoute: () => consoleRoute,
  path: '/ops/metrics',
  component: MetricsPage,
});

const routesRoute = createRoute({
  getParentRoute: () => consoleRoute,
  path: '/ops/routes',
  component: RoutesPage,
});

const cacheRoute = createRoute({
  getParentRoute: () => consoleRoute,
  path: '/ops/cache',
  component: CachePage,
});

const chaosRoute = createRoute({
  getParentRoute: () => consoleRoute,
  path: '/chaos',
  component: ChaosPage,
});

const configRoute = createRoute({
  getParentRoute: () => consoleRoute,
  path: '/config',
  component: ConfigPage,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  consoleRoute.addChildren([
    labRoute,
    overviewRoute,
    upstreamsRoute,
    logsRoute,
    metricsRoute,
    routesRoute,
    cacheRoute,
    chaosRoute,
    configRoute,
  ]),
]);

export const router = createRouter({
  routeTree,
  defaultPreload: 'intent',
  defaultPreloadStaleTime: 0,
  scrollRestoration: true,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
