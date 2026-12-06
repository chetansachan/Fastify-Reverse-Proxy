import { Link } from '@tanstack/react-router';
import {
  ArrowRight,
  BadgeCheck,
  Boxes,
  Gauge,
  HardDrive,
  HeartPulse,
  KeyRound,
  ShieldCheck,
} from 'lucide-react';
import { useHealthQuery, useUpstreamsQuery } from '../admin/hooks';
import { STEP_GROUPS, STEP_HELP } from '../lab/explain';
import { Badge } from '../components/ui/badge';
import { Card, CardHeader } from '../components/ui/card';
import { CodeBlock } from '../components/ui/code-block';

const CAPABILITIES = [
  {
    icon: Boxes,
    title: 'One address for every service',
    body: 'Clients call /users and /orders on port 8080. The gateway looks each path up in a config file and forwards it to the right backend, without the client knowing where that is.',
  },
  {
    icon: KeyRound,
    title: 'Checks who is calling',
    body: 'It verifies the login token (signature, issuer, audience, expiry) and the role, then passes the gateway’s own verified user headers to the service. Forgable headers sent by clients are stripped first.',
  },
  {
    icon: Gauge,
    title: 'Limits how often',
    body: 'A loose limit per IP runs before anything expensive, then a per-user limit per route. Over the limit, the request is answered with 429 without touching the backend.',
  },
  {
    icon: HardDrive,
    title: 'Answers repeats from memory',
    body: 'GET answers are kept in Redis for a short time. The second identical request is served from the cache and never reaches the service.',
  },
  {
    icon: HeartPulse,
    title: 'Keeps serving when things break',
    body: 'Instances are health-checked and load-balanced. A circuit breaker stops sending traffic to a failing instance, and a stale cached answer is used when nothing else works.',
  },
  {
    icon: ShieldCheck,
    title: 'And this console shows it',
    body: 'The gateway records what happened to every request. This console reads those records, lets you send test requests, and lets you break a demo service to watch the recovery.',
  },
];

const CURL_LOGIN = `curl -s -X POST http://localhost:8080/auth/login \\
  -H 'content-type: application/json' \\
  -d '{"sub":"u_demo","roles":["customer"]}'`;

const CURL_CALL = `curl -i http://localhost:8080/users/1 \\
  -H "authorization: Bearer $TOKEN"`;

const CURL_AGAIN = `curl -i http://localhost:8080/users/1 \\
  -H "authorization: Bearer $TOKEN"
# x-cache: HIT   <- the second call was answered from memory`;

const CURL_NO_TOKEN = `curl -i http://localhost:8080/users/1
# HTTP/1.1 401 Unauthorized
# { "code": "AUTH_REQUIRED", ... }`;

const POWERSHELL = `# PowerShell equivalent
$body = '{"sub":"u_demo","roles":["customer"]}'
$token = (Invoke-RestMethod -Method Post -Uri http://localhost:8080/auth/login \`
  -ContentType 'application/json' -Body $body).token

Invoke-WebRequest http://localhost:8080/users/1 \`
  -Headers @{ authorization = "Bearer $token" } | Select-Object StatusCode, Headers`;

const COMPOSE = `# from the project root
docker compose up --build

# then open http://localhost:5173  (console)
#            http://localhost:8080  (gateway)`;

const LOCAL = `# terminal 1: the four demo services
cd backend
npm install
docker run -d --rm -p 6379:6379 redis:7-alpine
npm run demo

# terminal 2: the gateway
cd backend
npm run dev

# terminal 3: this console
cd frontend
npm install
npm run dev`;

const SERVICES = [
  { name: 'users-service', routes: '/users, /whoami', ports: '3001, 3002', note: 'Two replicas, so you can watch load balancing.' },
  { name: 'orders-service', routes: '/orders', ports: '3010', note: 'Needs the customer or admin role.' },
  { name: 'auth-service', routes: '/auth/login', ports: '3003', note: 'Issues the demo tokens the gateway verifies.' },
];

export function StartHerePage() {
  const health = useHealthQuery();
  const upstreams = useUpstreamsQuery();

  const instances = Object.values(upstreams.data?.upstreams ?? {}).flatMap((upstream) => upstream.instances);
  const healthy = instances.filter((instance) => instance.health === 'healthy').length;

  return (
    <div className="space-y-6">
      <header className="max-w-3xl">
        <p className="label-caps">Start here</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
          One front door for your APIs
        </h1>
        <p className="mt-4 text-base leading-relaxed text-ink-soft">
          This app is an <strong className="font-semibold text-ink">API gateway</strong>: a server that sits between
          your users and your backend services. It decides who is calling, whether they are allowed, how often, and
          what can be answered from memory — and this console lets you watch that happen.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-2">
          <Link
            to="/"
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand px-4 font-semibold text-on-brand transition-colors hover:bg-brand-hover"
          >
            Trace
            <ArrowRight aria-hidden className="size-4" />
          </Link>
          <Link
            to="/traffic"
            className="inline-flex h-11 items-center gap-2 rounded-xl border border-line-strong bg-card px-4 font-medium text-ink transition-colors hover:border-brand/50 hover:bg-brand-soft/40"
          >
            See live traffic
          </Link>
        </div>
      </header>

      {/* The shape of the system, in one picture. */}
      <Card>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr_auto_1fr] sm:items-center">
          <div className="rounded-xl border border-line bg-card-raised p-4 text-center">
            <p className="text-sm font-medium text-ink-faint">Your client</p>
            <p className="mono mt-1 text-ink">GET /users/1</p>
          </div>
          <ArrowRight aria-hidden className="mx-auto size-5 rotate-90 text-ink-faint sm:rotate-0" />
          <div className="rounded-xl border-2 border-brand bg-brand-soft p-4 text-center">
            <p className="text-sm font-medium text-brand-ink">The gateway (port 8080)</p>
            <p className="mt-1 text-sm text-brand-ink/80">login · limits · cache · routing</p>
          </div>
          <ArrowRight aria-hidden className="mx-auto size-5 rotate-90 text-ink-faint sm:rotate-0" />
          <div className="min-w-0 space-y-2">
            {SERVICES.map((service) => (
              <div key={service.name} className="rounded-xl border border-line bg-card-raised px-4 py-2">
                <p className="text-sm font-medium text-ink">{service.name}</p>
                <p className="text-sm text-ink-faint">{service.routes}</p>
              </div>
            ))}
          </div>
        </div>
        <p className="mt-4 text-sm text-ink-soft">
          Only the gateway publishes a port. The services are reachable only through it, which is what makes the
          identity headers it adds trustworthy.
        </p>
      </Card>

      <Card>
        <CardHeader
          title="What it does for you"
          description="Six jobs, all of them things you would otherwise write into every service."
        />
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {CAPABILITIES.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.title} className="rounded-xl border border-line bg-card-raised p-4">
                <Icon aria-hidden className="size-5 text-brand" />
                <h3 className="mt-2 font-semibold text-ink">{item.title}</h3>
                <p className="mt-1 text-sm text-ink-soft">{item.body}</p>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card>
        <CardHeader
          title="How a request travels"
          description="Every request walks these six steps in this order. The order is the design: cheap checks run before expensive ones, and permission is checked before the cache."
        />
        <ol className="grid gap-3 sm:grid-cols-2">
          {STEP_GROUPS.map((step, index) => (
            <li key={step.key} className="flex gap-3 rounded-xl border border-line bg-card-raised p-4">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-semibold text-brand-ink">
                {index + 1}
              </span>
              <div>
                <h3 className="font-medium text-ink">{step.title}</h3>
                <p className="mt-0.5 text-sm text-ink-soft">{STEP_HELP[step.key]}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-4 text-sm text-ink-soft">
          When you send a request from <Link to="/" className="font-medium text-brand underline-offset-4 hover:underline">Trace</Link>,
          you see exactly which of these six steps answered it.
        </p>
      </Card>

      <Card>
        <CardHeader
          title="Run it"
          description="Pick one option. Both give you the console on port 5173 and the gateway on port 8080."
        />
        <div className="grid gap-5 lg:grid-cols-2">
          <div>
            <p className="mb-2 font-medium text-ink">Option A · Docker Compose (fastest)</p>
            <CodeBlock code={COMPOSE} caption="Terminal" />
            <p className="mt-2 text-sm text-ink-soft">
              The console starts with the admin token <code className="mono rounded bg-page px-1">demo-admin-token</code>{' '}
              already filled in.
            </p>
          </div>
          <div>
            <p className="mb-2 font-medium text-ink">Option B · Run each part locally</p>
            <CodeBlock code={LOCAL} caption="Terminal" />
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Check it works"
          description="Three calls through the gateway. The first gets a token, the second and third show the cache, the last shows a blocked request."
        />
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="min-w-0 space-y-2 rounded-xl border border-line bg-card-raised p-4">
            <p className="text-sm font-medium text-ink">1. Log in and keep the token</p>
            <CodeBlock code={CURL_LOGIN} caption="bash" />
            <p className="text-sm text-ink-soft">Returns a JSON body with a signed token.</p>
          </div>
          <div className="min-w-0 space-y-2 rounded-xl border border-line bg-card-raised p-4">
            <p className="text-sm font-medium text-ink">
              2. Call a protected route (paste the token into <code className="mono">$TOKEN</code>)
            </p>
            <CodeBlock code={CURL_CALL} caption="bash" />
            <p className="text-sm text-ink-soft">
              You get <Badge tone="ok">200</Badge> with <code className="mono">x-cache: MISS</code>.
            </p>
          </div>
          <div className="min-w-0 space-y-2 rounded-xl border border-line bg-card-raised p-4">
            <p className="text-sm font-medium text-ink">3. Send the same call again</p>
            <CodeBlock code={CURL_AGAIN} caption="bash" />
            <p className="text-sm text-ink-soft">
              Same body, but <code className="mono">x-cache: HIT</code> — no service was called.
            </p>
          </div>
          <div className="min-w-0 space-y-2 rounded-xl border border-line bg-card-raised p-4">
            <p className="text-sm font-medium text-ink">4. Send it with no token</p>
            <CodeBlock code={CURL_NO_TOKEN} caption="bash" />
            <p className="text-sm text-ink-soft">Blocked before it ever reached the cache or a service.</p>
          </div>
        </div>
        <div className="mt-4">
          <p className="mb-2 text-sm font-medium text-ink">Same thing in PowerShell</p>
          <CodeBlock code={POWERSHELL} caption="PowerShell" />
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Right now"
          description="Read live from the gateway's own health and admin endpoints."
          action={<Badge tone={health.data?.status === 'ok' ? 'ok' : health.error ? 'bad' : 'neutral'}>
            {health.data ? `Gateway ${health.data.status}` : health.error ? 'No answer' : 'Checking…'}
          </Badge>}
        />
        <dl className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-line bg-card-raised p-4">
            <dt className="text-[11px] font-medium uppercase tracking-wider text-ink-faint">
              Redis (cache and limits)
            </dt>
            <dd className="mono num mt-1 text-lg font-semibold text-ink">
              {health.data ? (health.data.redis === 'ok' ? 'Connected' : 'Down') : '—'}
            </dd>
          </div>
          <div className="rounded-xl border border-line bg-card-raised p-4">
            <dt className="text-[11px] font-medium uppercase tracking-wider text-ink-faint">
              Service instances healthy
            </dt>
            <dd className="mono num mt-1 text-lg font-semibold text-ink">
              {instances.length > 0 ? `${healthy} of ${instances.length}` : '—'}
            </dd>
          </div>
          <div className="rounded-xl border border-line bg-card-raised p-4">
            <dt className="text-[11px] font-medium uppercase tracking-wider text-ink-faint">Uptime</dt>
            <dd className="mono num mt-1 text-lg font-semibold text-ink">
              {health.data ? formatUptime(health.data.uptimeSec) : '—'}
            </dd>
          </div>
        </dl>
        {health.error ? (
          <p className="mt-4 rounded-xl border border-warn-line bg-warn-soft p-3 text-sm text-warn">
            The console could not reach the gateway. Start it with <code className="mono">docker compose up</code> or{' '}
            <code className="mono">npm run dev</code> in <code className="mono">backend/</code>. If it is running behind
            an admin token, set it with the <span className="font-medium text-ink">Admin token</span> button above.
          </p>
        ) : null}
      </Card>

      <Card>
        <CardHeader title="Where everything runs" />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-ink-faint">
              <tr className="border-b border-line">
                <th className="py-2.5 pr-4 font-medium">Part</th>
                <th className="py-2.5 pr-4 font-medium">Address</th>
                <th className="py-2.5 font-medium">What it is</th>
              </tr>
            </thead>
            <tbody className="text-ink-soft">
              <tr className="border-t border-line/80 transition-colors hover:bg-card-raised/60">
                <td className="py-2.5 pr-4 font-medium text-ink">Console</td>
                <td className="mono num py-2.5 pr-4">localhost:5173</td>
                <td className="py-2.5">This page. Reads the gateway, sends test requests through it.</td>
              </tr>
              <tr className="border-t border-line/80 transition-colors hover:bg-card-raised/60">
                <td className="py-2.5 pr-4 font-medium text-ink">Gateway</td>
                <td className="mono num py-2.5 pr-4">localhost:8080</td>
                <td className="py-2.5">The reverse proxy. All client traffic goes here.</td>
              </tr>
              {SERVICES.map((service) => (
                <tr key={service.name} className="border-t border-line/80 transition-colors hover:bg-card-raised/60">
                  <td className="py-2.5 pr-4 font-medium text-ink">{service.name}</td>
                  <td className="mono num py-2.5 pr-4">{service.ports}</td>
                  <td className="py-2.5">{service.note}</td>
                </tr>
              ))}
              <tr className="border-t border-line/80 transition-colors hover:bg-card-raised/60">
                <td className="py-2.5 pr-4 font-medium text-ink">Redis</td>
                <td className="mono num py-2.5 pr-4">localhost:6379</td>
                <td className="py-2.5">Cache and rate-limit counters, shared by every gateway process.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-4 flex items-start gap-2 text-sm text-ink-soft">
          <BadgeCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
          Not sure where to go next? Send a request from <Link to="/" className="font-medium text-brand underline-offset-4 hover:underline">Trace</Link>,
          then find the same request in <Link to="/traffic" className="font-medium text-brand underline-offset-4 hover:underline">Live traffic</Link>.
        </p>
      </Card>
    </div>
  );
}

function formatUptime(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)} s`;
  if (seconds < 3_600) return `${Math.round(seconds / 60)} min`;
  const hours = Math.floor(seconds / 3_600);
  const minutes = Math.round((seconds % 3_600) / 60);
  return `${hours} h ${minutes} min`;
}
