// [fastify-proxy]: draft implementation v1
import { useEffect, useState } from 'react';
import { AlertTriangle, Check, ClipboardCheck, FileCode2, RefreshCw } from 'lucide-react';
import { adminApi } from '../../admin/client';
import { useConfigQuery, useConfigYamlQuery } from '../../admin/hooks';
import { announce } from '../../lib/announcer';
import { PageHeader, Section } from '../../components/layout/page';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Textarea } from '../../components/ui/field';
import { TabsView } from '../../components/ui/tabs';
import { CopyButton } from '../../components/data/copy-button';
import { EmptyState, ErrorState, SkeletonRows } from '../../components/data/states';
import { useDocumentTitle } from '../../app/layouts/root-layout';

export function ConfigPage() {
  useDocumentTitle('Config Explorer · Gateway Console');
  const config = useConfigQuery();
  const configYaml = useConfigYamlQuery();
  const [editor, setEditor] = useState('');
  const [validation, setValidation] = useState<{ valid: boolean; errors: string[] } | null>(null);
  const [validating, setValidating] = useState(false);
  const [autoLoaded, setAutoLoaded] = useState(false);
  const [tab, setTab] = useState('routes');

  const yaml = configYaml.data?.yaml ?? '';

  useEffect(() => {
    if (yaml && !autoLoaded) {
      setEditor(yaml);
      setAutoLoaded(true);
    }
  }, [yaml, autoLoaded]);

  const validate = async () => {
    setValidating(true);
    try {
      const result = await adminApi.validateConfig(editor);
      setValidation(result);
      announce(result.valid ? 'Configuration is valid' : `Configuration has ${result.errors.length} errors`);
    } catch (error) {
      setValidation({ valid: false, errors: [error instanceof Error ? error.message : 'Validation request failed'] });
    } finally {
      setValidating(false);
    }
  };

  if (config.isError && !config.data) {
    return (
      <ErrorState
        title="Config unavailable"
        message={config.error instanceof Error ? config.error.message : 'Could not load /admin/config'}
        onRetry={() => void config.refetch()}
      />
    );
  }

  if (config.isLoading) {
    return <SkeletonRows rows={6} />;
  }

  if (!config.data) {
    return <EmptyState title="No configuration returned" />;
  }

  const routes = config.data.routes;
  const upstreams = Object.entries(config.data.upstreams);

  const routesTable = (
    <div className="overflow-x-auto rounded-sm border border-line-soft scroll-region">
      <table className="w-full min-w-[56rem] text-left text-sm">
        <caption className="sr-only">Parsed route table</caption>
        <thead className="bg-panel text-xs text-ink-subtle">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">Id</th>
            <th scope="col" className="px-3 py-2 font-medium">Prefix</th>
            <th scope="col" className="px-3 py-2 font-medium">Upstream</th>
            <th scope="col" className="px-3 py-2 font-medium">Methods</th>
            <th scope="col" className="px-3 py-2 font-medium">Auth / roles</th>
            <th scope="col" className="px-3 py-2 font-medium">Rate limit</th>
            <th scope="col" className="px-3 py-2 font-medium">Cache</th>
            <th scope="col" className="px-3 py-2 font-medium">Body / timeout</th>
          </tr>
        </thead>
        <tbody>
          {routes.map((route) => (
            <tr key={route.id} className="border-t border-line-soft">
              <th scope="row" className="px-3 py-2 text-left font-medium text-ink">{route.id}</th>
              <td className="mono px-3 py-2 text-xs">{route.prefix}</td>
              <td className="mono px-3 py-2 text-xs">{route.upstream}</td>
              <td className="mono px-3 py-2 text-xs">{route.methods.join(', ')}</td>
              <td className="px-3 py-2 text-xs">
                {route.auth}
                {route.roles ? ` · ${route.roles.join(', ')}` : ''}
              </td>
              <td className="num px-3 py-2 text-xs">
                {route.rateLimit ? `${route.rateLimit.max}/${route.rateLimit.windowMs / 1_000}s · ${route.rateLimit.key}` : '—'}
              </td>
              <td className="px-3 py-2 text-xs">
                {route.cache ? `${route.cache.ttlMs / 1_000}s · ${route.cache.vary.join(', ')}` : '—'}
              </td>
              <td className="num px-3 py-2 text-xs">
                {route.bodyLimitBytes ? `${route.bodyLimitBytes} B` : 'default'} / {route.timeoutMs ?? 'default'} ms
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const upstreamsTable = (
    <div className="overflow-x-auto rounded-sm border border-line-soft scroll-region">
      <table className="w-full min-w-[46rem] text-left text-sm">
        <caption className="sr-only">Parsed upstream definitions</caption>
        <thead className="bg-panel text-xs text-ink-subtle">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">Upstream</th>
            <th scope="col" className="px-3 py-2 font-medium">Strategy</th>
            <th scope="col" className="px-3 py-2 font-medium">Instances</th>
            <th scope="col" className="px-3 py-2 font-medium">Timeouts</th>
            <th scope="col" className="px-3 py-2 font-medium">Breaker</th>
            <th scope="col" className="px-3 py-2 font-medium">Retries</th>
          </tr>
        </thead>
        <tbody>
          {upstreams.map(([name, upstream]) => (
            <tr key={name} className="border-t border-line-soft align-top">
              <th scope="row" className="px-3 py-2 text-left font-medium text-ink">{name}</th>
              <td className="px-3 py-2 text-xs">{upstream.strategy}</td>
              <td className="mono px-3 py-2 text-xs">
                {upstream.instances.map((instance) => (
                  <span key={instance.url} className="block break-all">
                    {instance.url} (w{instance.weight})
                  </span>
                ))}
              </td>
              <td className="num px-3 py-2 text-xs">
                {upstream.timeouts.connectMs} / {upstream.timeouts.headersMs} / {upstream.timeouts.bodyMs} ms
              </td>
              <td className="num px-3 py-2 text-xs">
                {Math.round(upstream.circuitBreaker.failureRate * 100)}% · {upstream.circuitBreaker.minRequests} req ·{' '}
                {upstream.circuitBreaker.openForMs / 1_000}s
              </td>
              <td className="px-3 py-2 text-xs">
                {upstream.retries.max} × {upstream.retries.methods.join(', ')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const yamlView = (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-ink-subtle">
          Parsed and secret-free. Environment placeholders are resolved before reaching this view.
        </p>
        <CopyButton value={yaml} label="Copy YAML" />
      </div>
      <pre className="mono max-h-[36rem] overflow-auto rounded-sm border border-line-soft bg-panel p-4 text-[11px] text-ink scroll-region">
        {yaml}
      </pre>
    </div>
  );

  const validator = (
    <div className="space-y-3">
      <p className="rounded-xs border border-line-soft bg-panel px-3 py-2 text-xs text-ink-subtle">
        Validation runs through the gateway&apos;s own parser and semantic checks, so errors match boot errors exactly.
        Validating never applies the config; changes require a rolling restart.
      </p>
      <Textarea
        label="gateway.yaml"
        hideLabel
        value={editor}
        onChange={(event) => {
          setEditor(event.target.value);
          setValidation(null);
        }}
        className="min-h-80"
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => void validate()} loading={validating}>
          <ClipboardCheck aria-hidden className="size-3.5" /> Validate
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setEditor(yaml)}>
          <RefreshCw aria-hidden className="size-3.5" /> Load current config
        </Button>
      </div>

      {validation ? (
        validation.valid ? (
          <div className="flex items-center gap-2 rounded-xs border border-ok/30 bg-ok-bg px-3 py-2 text-sm text-ok">
            <Check aria-hidden className="size-4" /> Configuration is valid.
          </div>
        ) : (
          <div className="rounded-xs border border-bad/30 bg-bad-bg p-3">
            <p className="flex items-center gap-2 text-sm font-medium text-bad">
              <AlertTriangle aria-hidden className="size-4" /> {validation.errors.length} validation error
              {validation.errors.length === 1 ? '' : 's'}
            </p>
            <ul className="mt-2 space-y-1">
              {validation.errors.map((error, index) => (
                <li key={`${index}-${error}`} className="mono break-words text-xs text-ink">
                  {error}
                </li>
              ))}
            </ul>
          </div>
        )
      ) : null}
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="CONFIGURATION EXPLORER"
        title="Gateway Configuration"
        description="The running gateway's parsed configuration. Secrets stay server-side; the validator uses the real parser."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={config.data.admin.demoMode ? 'warn' : 'ok'}>
              {config.data.admin.demoMode ? 'demo mode' : 'production mode'}
            </Badge>
            <Badge tone={config.data.admin.tokenRequired ? 'ok' : 'warn'}>
              {config.data.admin.tokenRequired ? 'admin token required' : 'admin endpoints open'}
            </Badge>
          </div>
        }
      />

      <p className="mono text-xs text-ink-subtle">
        source: {config.data.sourcePath ?? 'in-memory config'}
      </p>

      <TabsView
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'routes', label: `Routes (${routes.length})`, content: routesTable },
          { value: 'upstreams', label: `Upstreams (${upstreams.length})`, content: upstreamsTable },
          {
            value: 'yaml',
            label: 'YAML',
            content: (
              <Section title="Resolved configuration" description="Copyable, read-only, secret-free.">
                {yamlView}
              </Section>
            ),
          },
          {
            value: 'validate',
            label: 'Validate',
            content: (
              <Section title="Validate a gateway.yaml" description="Paste or edit a config, then validate against the running schema.">
                {validator}
              </Section>
            ),
          },
        ]}
      />

      <p className="flex items-center gap-1.5 text-xs text-ink-subtle">
        <FileCode2 aria-hidden className="size-3.5" />
        Auth issuer {config.data.auth.issuer} · audience {config.data.auth.audience} · algorithms{' '}
        {config.data.auth.algorithms.join(', ')}.
      </p>
    </div>
  );
}
