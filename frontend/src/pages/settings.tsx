import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Eraser, Settings as SettingsIcon } from 'lucide-react';
import { adminApi } from '../admin/client';
import { useConfigQuery, useConfigYamlQuery } from '../admin/hooks';
import { useConsoleStore } from '../admin/store';
import type { RouteView } from '../admin/types';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardHeader, PageHeader } from '../components/ui/card';
import { Textarea } from '../components/ui/field';

function duration(ms: number): string {
  if (ms < 1_000) return `${ms} ms`;
  if (ms < 60_000) return `${Math.round(ms / 1_000)} s`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)} min`;
  return `${Math.round(ms / 3_600_000)} h`;
}

function size(bytes: number | null): string {
  if (bytes === null) return '—';
  if (bytes >= 1_048_576) return `${Math.round(bytes / 1_048_576)} MB`;
  if (bytes >= 1_024) return `${Math.round(bytes / 1_024)} KB`;
  return `${bytes} B`;
}

function loginLabel(route: RouteView): string {
  if (route.auth === 'none') return 'Not needed';
  if (route.auth === 'optional') return 'Optional';
  return route.roles && route.roles.length > 0 ? `Required (${route.roles.join(', ')})` : 'Required';
}

function cacheLabel(route: RouteView): string {
  if (!route.cache) return 'Off';
  const scope = route.cache.vary.includes('user') ? 'per user' : 'shared';
  return `${duration(route.cache.ttlMs)}, ${scope}`;
}

export function SettingsPage() {
  const config = useConfigQuery();
  const yaml = useConfigYamlQuery();
  const queryClient = useQueryClient();
  const pushToast = useConsoleStore((state) => state.pushToast);
  const [clearing, setClearing] = useState<string | null>(null);
  const [showYaml, setShowYaml] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [validation, setValidation] = useState<{ valid: boolean; errors: string[] } | null>(null);
  const [validating, setValidating] = useState(false);

  const routes = config.data?.routes ?? [];
  const cachedRoutes = routes.filter((route) => route.cache);

  const clearCache = async (route: RouteView) => {
    setClearing(route.id);
    try {
      const result = await adminApi.invalidateCache(route.id);
      pushToast({
        tone: 'ok',
        title: `Cache cleared for ${route.prefix}`,
        message: `Old entries are now ignored (version ${result.version}).`,
      });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'config'] });
    } catch (error) {
      pushToast({
        tone: 'bad',
        title: 'Could not clear the cache',
        message: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setClearing(null);
    }
  };

  const validate = async () => {
    if (!draft) return;
    setValidating(true);
    try {
      setValidation(await adminApi.validateConfig(draft));
    } catch (error) {
      setValidation({ valid: false, errors: [error instanceof Error ? error.message : 'Validation failed'] });
    } finally {
      setValidating(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="What the gateway was told to do: which paths it answers, which service each one goes to, its login and rate-limit rules, and what it caches. Read-only, straight from the running config."
        action={
          config.data ? (
            <Badge tone={config.data.admin.demoMode ? 'warn' : 'ok'}>
              {config.data.admin.demoMode ? 'Demo mode on' : 'Demo mode off'}
            </Badge>
          ) : undefined
        }
      />

      <Card>
        <CardHeader
          title="Routes"
          description="Each row is one entry from the config file. The gateway matches the path first, then applies that route's rules."
          icon={<SettingsIcon aria-hidden className="size-5" />}
        />

        {routes.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-sm text-ink-soft">
            {config.error
              ? 'Could not read /admin/config. Check the gateway is running and the admin token is correct.'
              : 'Loading routes…'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[48rem] text-left text-sm">
              <thead className="text-[11px] uppercase tracking-wider text-ink-faint">
                <tr className="border-b border-line">
                  <th scope="col" className="py-2.5 pr-4 font-medium">Path</th>
                  <th scope="col" className="py-2.5 pr-4 font-medium">Goes to</th>
                  <th scope="col" className="py-2.5 pr-4 font-medium">Login</th>
                  <th scope="col" className="py-2.5 pr-4 font-medium">Rate limit</th>
                  <th scope="col" className="py-2.5 pr-4 font-medium">Cache</th>
                  <th scope="col" className="py-2.5 font-medium">Max body</th>
                </tr>
              </thead>
              <tbody>
                {routes.map((route) => (
                  <tr
                    key={route.id}
                    className="border-t border-line/80 align-top transition-colors hover:bg-card-raised/60"
                  >
                    <td className="py-3 pr-4">
                      <span className="mono font-medium text-ink">{route.prefix}</span>
                      <span className="mono block text-xs text-ink-faint">{route.methods.join(' ')}</span>
                    </td>
                    <td className="mono py-3 pr-4 text-ink-soft">{route.upstream}</td>
                    <td className="py-3 pr-4 text-ink-soft">{loginLabel(route)}</td>
                    <td className="py-3 pr-4 text-ink-soft">
                      {route.rateLimit
                        ? `${route.rateLimit.max} per ${duration(route.rateLimit.windowMs)} per ${route.rateLimit.key}`
                        : 'Unlimited'}
                    </td>
                    <td className="py-3 pr-4 text-ink-soft">{cacheLabel(route)}</td>
                    <td className="py-3 text-ink-soft">{size(route.bodyLimitBytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Cache"
          description="Clearing a route's cache bumps its version number. Requests after that go to the service again, even if an old answer is still stored."
          icon={<Eraser aria-hidden className="size-5" />}
        />
        {cachedRoutes.length === 0 ? (
          <p className="text-sm text-ink-soft">No route in this config uses the cache.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {cachedRoutes.map((route) => (
              <li
                key={route.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card-raised p-3"
              >
                <div>
                  <p className="mono font-medium text-ink">{route.prefix}</p>
                  <p className="text-sm text-ink-soft">Kept for {route.cache ? duration(route.cache.ttlMs) : '—'}</p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={clearing === route.id}
                  onClick={() => void clearCache(route)}
                >
                  Clear cache
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="Gateway settings" description="A few values worth knowing. Everything else is in the YAML below." />
        <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-line bg-card-raised p-3">
            <dt className="text-[11px] font-medium uppercase tracking-wider text-ink-faint">Listens on</dt>
            <dd className="mono num mt-1 text-ink">
              {config.data ? `${config.data.server.host}:${config.data.server.port}` : '—'}
            </dd>
          </div>
          <div className="rounded-xl border border-line bg-card-raised p-3">
            <dt className="text-[11px] font-medium uppercase tracking-wider text-ink-faint">Global IP limit</dt>
            <dd className="mt-1 text-ink">
              {config.data
                ? `${config.data.server.globalRateLimit.max} per ${duration(config.data.server.globalRateLimit.windowMs)}`
                : '—'}
            </dd>
          </div>
          <div className="rounded-xl border border-line bg-card-raised p-3">
            <dt className="text-[11px] font-medium uppercase tracking-wider text-ink-faint">Default body limit</dt>
            <dd className="mt-1 text-ink">{config.data ? size(config.data.server.bodyLimitBytes) : '—'}</dd>
          </div>
          <div className="rounded-xl border border-line bg-card-raised p-3">
            <dt className="text-[11px] font-medium uppercase tracking-wider text-ink-faint">Admin token</dt>
            <dd className="mt-1 text-ink">{config.data ? (config.data.admin.tokenRequired ? 'Required' : 'Not set') : '—'}</dd>
          </div>
        </dl>
        {config.data?.sourcePath ? (
          <p className="mt-3 text-sm text-ink-faint">
            Loaded from <code className="mono">{config.data.sourcePath}</code>. Changing the file needs a restart.
          </p>
        ) : null}
      </Card>

      <Card>
        <button
          type="button"
          className="flex w-full cursor-pointer items-center justify-between gap-2 text-left"
          aria-expanded={showYaml}
          onClick={() => setShowYaml((open) => !open)}
        >
          <span>
            <span className="text-lg font-semibold text-ink">The config file</span>
            <span className="mt-0.5 block text-sm text-ink-soft">
              Read the YAML, or paste a changed version and check it against the gateway’s real parser.
            </span>
          </span>
          <ChevronDown
            aria-hidden
            className={`size-5 shrink-0 text-ink-faint transition-transform ${showYaml ? 'rotate-180' : ''}`}
          />
        </button>

        {showYaml ? (
          <div className="mt-4 space-y-4">
            <div>
              <p className="mb-2 text-sm font-medium text-ink">Current config (read-only)</p>
              <div className="overflow-hidden rounded-xl border border-line bg-page">
                <div className="flex items-center justify-between gap-2 border-b border-line/80 px-4 py-2">
                  <span className="label-caps">gateway.yaml</span>
                  <span className="mono text-[11px] text-ink-faint">read-only</span>
                </div>
                <pre className="mono max-h-80 overflow-auto p-4 text-[13px] leading-6 text-ink-soft">
                  {yaml.data?.yaml ?? 'Loading…'}
                </pre>
              </div>
            </div>
            <div>
              <Textarea
                label="Check a changed config"
                value={draft ?? ''}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="Paste YAML here"
                hint="This runs the same validation the gateway runs at boot. Nothing is applied."
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button size="sm" loading={validating} disabled={!draft?.trim()} onClick={() => void validate()}>
                  Check config
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!yaml.data}
                  onClick={() => {
                    setDraft(yaml.data?.yaml ?? '');
                    setValidation(null);
                  }}
                >
                  Load current config into the box
                </Button>
                {validation ? (
                  <Badge tone={validation.valid ? 'ok' : 'bad'}>
                    {validation.valid ? 'Valid' : `${validation.errors.length} problem(s)`}
                  </Badge>
                ) : null}
              </div>
              {validation && !validation.valid ? (
                <ul className="mt-2 space-y-1 rounded-lg border border-bad-line bg-bad-soft p-3 text-sm text-bad">
                  {validation.errors.map((error) => (
                    <li key={error}>{error}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
