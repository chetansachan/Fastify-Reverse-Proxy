import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RouterProvider } from '@tanstack/react-router';
import { Providers } from './providers';
import { router } from './router';
import type { GatewayConfigView } from '../admin/types';

const configFixture: GatewayConfigView = {
  sourcePath: './config/gateway.yaml',
  server: {
    port: 8080,
    host: '0.0.0.0',
    trustProxy: false,
    globalRateLimit: { max: 1000, windowMs: 60_000 },
    requestTimeoutMs: 30_000,
    keepAliveTimeoutMs: 65_000,
    headersTimeoutMs: 20_000,
    bodyLimitBytes: 1_048_576,
    drainDelayMs: 2_000,
  },
  auth: {
    issuer: 'https://auth.example.local',
    audience: 'gateway',
    algorithms: ['RS256'],
    clockToleranceSec: 5,
    denylist: { enabled: false, failClosed: true },
    forwardAuthorization: false,
    jwksConfigured: true,
  },
  redis: { keyPrefix: 'gw:', url: 'redis://127.0.0.1:6379' },
  admin: { demoMode: true, tokenRequired: false },
  upstreams: {},
  routes: [
    {
      id: 'users',
      prefix: '/users',
      upstream: 'users-service',
      methods: ['GET', 'HEAD'],
      auth: 'required',
      roles: null,
      rateLimit: { max: 100, windowMs: 60_000, key: 'user' },
      cache: null,
      bodyLimitBytes: null,
      timeoutMs: null,
      stripPrefix: false,
      addPrefix: null,
    },
  ],
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('console router smoke', () => {
  beforeEach(async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/admin/events')) return new Response(null, { status: 403 });
        if (url.includes('/admin/config')) return json(configFixture);
        if (url.includes('/admin/upstreams')) return json({ status: 'ok', upstreams: {} });
        if (url.includes('/admin/chaos')) return json({ enabled: true, instances: [] });
        if (url.includes('/health')) return json({ status: 'ok', redis: 'ok', uptimeSec: 10, upstreams: {} });
        if (url.includes('/metrics')) return new Response('', { headers: { 'content-type': 'text/plain' } });
        return json({}, 404);
      }),
    );
    await router.navigate({ to: '/lab' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders the Request Lab through the real router and pipeline', async () => {
    const { unmount } = render(
      <Providers>
        <RouterProvider router={router} />
      </Providers>,
    );

    expect(await screen.findByRole('heading', { level: 1, name: 'Request Lab' })).toBeInTheDocument();
    expect(screen.getByText(/Send a request to trace which stage handled it/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Send request/i })).toBeInTheDocument();
    unmount();
  });
});
