// [fastify-proxy]: draft implementation v1
import { adminHeaders, getAdminToken } from './session';
import type {
  ChaosResponse,
  GatewayConfigView,
  HealthSnapshot,
  UpstreamsSnapshot,
} from './types';

export const API_BASE = import.meta.env.VITE_GATEWAY_URL ?? '';

export class AdminApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'AdminApiError';
    this.status = status;
    this.code = code;
  }
}

async function readError(response: Response): Promise<AdminApiError> {
  let message = response.statusText || `HTTP ${response.status}`;
  let code: string | undefined;
  try {
    const body = (await response.json()) as { message?: string; code?: string };
    if (typeof body.message === 'string') message = body.message;
    if (typeof body.code === 'string') code = body.code;
  } catch {
    // Fall back to the status text.
  }
  return new AdminApiError(response.status, message, code);
}

async function adminFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('accept', 'application/json');
  for (const [name, value] of Object.entries(adminHeaders())) headers.set(name, value);
  if (init.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }

  const response = await fetch(`${API_BASE}${path}`, { ...init, headers, cache: 'no-store' });
  if (!response.ok) throw await readError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const adminApi = {
  upstreams(): Promise<UpstreamsSnapshot> {
    return adminFetch<UpstreamsSnapshot>('/admin/upstreams');
  },

  health(): Promise<HealthSnapshot> {
    return adminFetch<HealthSnapshot>('/health');
  },

  config(): Promise<GatewayConfigView> {
    return adminFetch<GatewayConfigView>('/admin/config');
  },

  configYaml(): Promise<{ yaml: string }> {
    return adminFetch<{ yaml: string }>('/admin/config/yaml');
  },

  async metricsText(): Promise<string> {
    const response = await fetch(`${API_BASE}/metrics`, {
      headers: { accept: 'text/plain', ...adminHeaders() },
      cache: 'no-store',
    });
    if (!response.ok) throw await readError(response);
    return response.text();
  },

  async validateConfig(yaml: string): Promise<{ valid: boolean; errors: string[] }> {
    return adminFetch('/admin/config/validate', {
      method: 'POST',
      body: JSON.stringify({ yaml }),
    });
  },

  async invalidateCache(routeId: string): Promise<{ routeId: string; version: number }> {
    return adminFetch('/admin/cache/invalidate', {
      method: 'POST',
      body: JSON.stringify({ routeId }),
    });
  },

  chaos(): Promise<ChaosResponse> {
    return adminFetch<ChaosResponse>('/admin/chaos');
  },

  async setChaos(input: {
    instance: string;
    failRate?: number;
    delayMs?: number;
    down?: boolean;
  }): Promise<{ instance: string; statusCode: number; chaos: unknown }> {
    return adminFetch('/admin/chaos', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
};

export function hasAdminToken(): boolean {
  return getAdminToken().length > 0;
}
