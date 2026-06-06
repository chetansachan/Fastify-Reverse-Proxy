# Fastify Reverse Proxy + Gateway Control Console

A policy-driven API gateway with a control and observability console. The backend proxies bytes, not business logic: it never parses or rewrites bodies, and it never learns what a "user" or an "order" is. The console makes the invisible pipeline visible — which stage rejected a request, which instance served it, why a circuit opened.

```
backend/    Fastify 5 gateway, Redis cache/limits, demo services, tests
frontend/   React 19 + Vite control console
```

## Quick start

### Docker Compose

```bash
docker compose up --build
```

- Gateway: <http://localhost:8080>
- Console: <http://localhost:5173>

Only the gateway and console publish ports. Upstreams live on an internal Docker network with no published ports; the console's nginx forwards `/admin`, `/auth`, `/users`, `/orders`, `/whoami` and `/nope` to the gateway same-origin, including SSE.

Compose sets `ADMIN_TOKEN=demo-admin-token`. Open **Admin connection** in the console sidebar and paste it, or run with the token unset locally. The demo login goes through the gateway:

```bash
TOKEN=$(curl -s -X POST http://localhost:8080/auth/login \
  -H 'content-type: application/json' -d '{"sub":"u_demo","roles":["customer"]}' | jq -r .token)

curl -s -H "authorization: Bearer $TOKEN" http://localhost:8080/users/1
```

### Local development

```bash
# terminal 1
cd backend
npm install
docker run -d --rm -p 6379:6379 redis:7-alpine
npm run demo        # users 3001/3002, orders 3010, auth 3003
npm run dev         # gateway 8080

# terminal 2
cd frontend
npm install
npm run dev         # console 5173, proxying to 8080
```

## Backend

### Pipeline

```
Client ─► request id ─► load shed ─► IP limit ─► route match ─► auth ─► roles ─► user limit ─► body guard
                                                                         │
                                              cache lookup ─HIT─► reply ◄┘
                                                     └MISS► pick instance ─► breaker ─► reply.from ─► upstream
                                                                                       │
                                                     Redis: cache, rate limits, versions, denylist
```

The order is the design. Cheap checks run before anything expensive; authorization runs before the cache, so an unauthorized caller can never receive someone else's cached response. Identity headers are trustworthy only because the gateway strips client-supplied `x-user-*`, `x-internal-*` and `x-gateway-*`, and because upstreams are unreachable except through it.

| # | Stage | Mechanism |
|---|---|---|
| 1 | Request context | request id validation, spoofable header stripping |
| 2 | Load shedding | `@fastify/under-pressure` |
| 3 | CORS | `@fastify/cors`, preflight before auth |
| 4 | IP rate limit | root `onRequest`, Redis-backed |
| 5 | Route match | Fastify router |
| 6 | Authentication | `@fastify/jwt` + JWKS, pinned algorithms/issuer/audience |
| 7 | Authorization | coarse roles |
| 8 | Route/user limit | Redis Lua fixed window, after auth |
| 9 | Body guard | counting stream in `preParsing` |
| 10 | Cache lookup | Redis, per-user keys |
| 11 | Proxy | instance pick, breaker, streaming `reply.from` |
| 12 | Response shaping | header filtering |
| 13 | Output headers | request id, cache, trace |
| 14 | Accounting | metrics + one access log line |

### Stack

Fastify 5, `@fastify/reply-from` (undici), `@fastify/jwt` + `get-jwks`, `@fastify/rate-limit`, `@fastify/under-pressure`, Redis 7/ioredis, `prom-client`, TypeBox config validation, Vitest + Testcontainers.

### Configuration

`backend/config/gateway.yaml` is the working demo; `gateway.example.yaml` is the documented template; `gateway.loadtest.yaml` raises the limits and adds benchmark routes.

Everything is validated at boot: TypeBox reports structural errors with paths, then semantic checks reject unknown upstreams, duplicate/overlapping routes, unsafe JWT algorithms, roles without `auth: required`, `vary: [user]` without auth, and cache config on non-idempotent-only routes. Durations use `ms/s/m/h`; sizes use `B/KB/MB/GB`.

`server.trustProxy` takes trusted addresses/CIDRs, or `true` only behind a boundary. Numeric hop counts are rejected because Fastify 5 deliberately fails closed on them (a direct client could spoof enough `X-Forwarded-For` entries).

### Admin plane

| Endpoint | Purpose |
|---|---|
| `GET /livez` | process is up |
| `GET /readyz` | initial probes done, Redis state, not shutting down |
| `GET /health` | aggregated upstream/instance/breaker state |
| `GET /metrics` | Prometheus text |
| `GET /admin/upstreams` | breaker and health snapshot |
| `GET /admin/config` | parsed, secret-free config |
| `POST /admin/config/validate` | validate YAML with the real parser |
| `GET /admin/events` | SSE access-log stream (sanitized, hashed user ids) |
| `POST /admin/cache/invalidate` | bump a route's cache version |
| `GET /admin/chaos` | demo instances and current chaos state |
| `POST /admin/chaos` | forward chaos to a private demo instance (demo mode only) |

With `admin.token`/`ADMIN_TOKEN` set, everything except `/livez` and `/readyz` requires `x-admin-token`. Demo/chaos and lab tracing are gated by `admin.demoMode` (false in the production template). When a request sends `x-gateway-lab: true` and demo mode is on, the gateway returns `x-gateway-trace` (`context=ok;rl_ip=ok;route=users;auth=ok;rl=ok:99;cache=miss;instance=...;upstream=200`) plus `server-timing` for the measured upstream leg.

### Caching

Key: `gw:cache:v1:{routeId}:{version}:{method}:{sha1(path+sortedQuery)}:{varyHash}`.

- Authenticated routes default to per-user keys; shared caching needs an explicit `vary: [none]`.
- Anonymous requests on a `vary: [user]` route bypass the cache instead of sharing a bucket.
- `Set-Cookie`, `no-store`/`private`/`no-cache`, `Vary: *` and event streams are never stored.
- Bodies are teed through a bounded transform; clients never wait for the Redis write.
- Concurrent misses are coalesced in-process; writes bump a per-route version counter.
- `staleIfError` covers upstream 5xx as well as connection failures.

### Failure decisions

| Dependency | Behavior |
|---|---|
| Redis down, cache | miss + `x-cache: BYPASS` |
| Redis down, limiters | fail open |
| Redis down, denylist | configurable, defaults closed |
| No usable instance / circuit open | 503 + `Retry-After`, or stale cache |
| Upstream timeout / refused | 504 / 502, no internal details |
| Upstream 4xx/5xx | passed through untouched |

Retries are limited to `GET`/`HEAD`, before response bytes are sent, and by a budget (10%, floor 10). The breaker is per instance: rolling failure window, minimum sample size, half-open probes, exponential cool-down with jitter.

## Console

### Surfaces

| Route | Purpose |
|---|---|
| `/lab` | Request Lab: send real requests, run scenarios, see the terminating stage |
| `/ops` | topology, stat tiles, instance drawer, transitions |
| `/ops/upstreams` | health/circuit table with per-instance detail |
| `/ops/logs` | live SSE log, filters in URL, pause + buffered count |
| `/ops/metrics` | uPlot time series, latency histogram, table alternatives |
| `/ops/routes`, `/ops/cache` | parsed routes, live counters, cache invalidation |
| `/chaos` | demo-only sliders, take down/restore, traffic generator, circuit diagram |
| `/config` | route/upstream tables, YAML view, validator |
| `/` | scroll-driven pipeline/trust/failure story |

### Data flow

```
/admin/upstreams (2s) ─┐
/health (2s) ──────────┼─► TanStack Query ─► components
/metrics (5s) ─────────┘
/admin/config (once)
/admin/events (SSE) ─► rAF-batched Zustand ring buffer ─► log + stats
POST /auth/login ─► in-memory token ─► Request Lab fetch through the gateway
```

Server state lives in Query, the live buffer in Zustand, and GSAP only reads state. The event stream uses `@microsoft/fetch-event-source` with exponential backoff + jitter, a `live/degraded/reconnecting/unauthorized/unreachable` state machine, and no retry after auth failure. Events are bounded at 5,000 and flushed at most once per animation frame; paused mode freezes the view and counts arrivals. The log renders the newest 200 rows and never puts `aria-live` on the table.

### Measured vs inferred

When `x-gateway-trace` is present, the stage outcome is **measured** and drawn solid. Otherwise the console maps `x-gateway-error`/`code`, `x-cache` and the status to a stage and labels it **inferred**, drawn dashed, with the summary suffix "(inferred)". The 429 tier is ambiguous without a trace and is labeled as such. Network failures show "No response from the gateway" at the top rather than guessing a stage. Per-stage durations are shown only for the measured upstream leg (`server-timing`); the browser otherwise shows total latency.

### Motion and accessibility

- Runtime: Vite + React 19 + TypeScript strict, TanStack Router/Query, Zustand, GSAP + `@gsap/react`, Radix primitives, Tailwind v4 tokens, uPlot, YAML.
- Motion tokens live in `src/motion/tokens.ts` and CSS variables; only transform/opacity are animated; motion explanations are capped; no infinite loops.
- `prefers-reduced-motion` disables packets, scroll reveals and pulses; content remains fully visible.
- One throttled status region (`#live-region`) announces transitions, lab results and link state; toasts use `role=status`/`alert`.
- Health/circuit/burst cells always carry text or an icon, never color alone. Charts have table alternatives. The pipeline is a native `<ol>` with `aria-current="step"`. Focus rings are 2px with scroll padding in drawers and logs.
- Tokens define color/radius/type; state colors use feedback tokens plus labels. The dark pipeline lane uses `data-surface="inverse"` focus colors.

### Console security

- The console is internal tooling. It is served behind nginx, which forwards only the admin/demo route prefixes to the gateway same-origin; `/health`, `/metrics` and `/admin/*` are never part of the public route table.
- The Request Lab only targets the current origin and the route prefixes returned by `/admin/config` (plus `/nope` for the 404 demo); it cannot become an arbitrary HTTP client.
- Response bodies are text-only, capped at 256 KB, binary content is summarized, and JSON is pretty-printed read-only.
- Admin tokens are tab-scoped session storage, sent as `x-admin-token`, masked in views, and never logged by the console.
- Destructive actions (cache invalidation, taking an instance down) use a confirm dialog that names the object.

## Testing

```bash
cd backend && npm test        # 118 tests: unit + integration (real Redis via Testcontainers)
cd frontend && npm test       # 30 tests: stage-map, metrics quantiles/rates, ring buffer,
                              # allowlist, redaction, status badges, real-router smoke
```

Backend integration suites skip if Docker/Testcontainers is unavailable. Console tests cover measured-vs-inferred stage mapping, Prometheus parsing (escaped labels, histogram interpolation, counter resets), bounded buffers, and the status component's unknown/stale states.

## Measured overhead

`backend/scripts/load.ts` compares direct-to-upstream with the gateway using autocannon. On a shared Windows laptop running autocannon, four demo services, Redis and the gateway on the same CPU:

| Scenario | Throughput | p50 | p99 |
|---|---|---|---|
| Direct `/whoami` (25 connections) | 9,429 rps | 2 ms | 4 ms |
| Gateway, authenticated `/whoami` (25 connections) | 1,398 rps | 16 ms | 32 ms |
| Gateway, public route (25 connections) | 1,656 rps | 14 ms | 23 ms |
| Single connection | 7,051 vs 1,747 rps | — | — |

Single-connection throughput implies roughly **0.4 ms of gateway overhead per request** (cached JWKS verification + two Redis limiter calls + undici hop). The 25-connection figures are queueing-dominated on a shared host; use `CONFIG_PATH=config/gateway.loadtest.yaml`.

## Project layout

```
backend/
  src/
    app.ts, server.ts          buildApp() factory + process lifecycle
    config/                    schema, loader, semantic validation, env
    plugins/                   request context, redis, security, auth, limits, cache, upstreams, metrics, events, errors
    gateway/                   route registrar, proxy, headers, path, policy hooks
    upstream/                  instances, balancers, breaker, health checker, retry budget
    cache/                     store, keys, cacheability, single-flight, streaming tee
    rate-limit/                Redis fixed-window limiter for per-route tiers
    admin/                     health, metrics, config, SSE, cache invalidation, demo chaos
    observability/             logger, prom-client metrics, access event bus
  config/                      gateway.yaml, example, load-test config
  demo/                        users (2 replicas), orders, auth (RS256 + JWKS)
  test/                        unit, integration, helpers, Redis global setup
frontend/
  src/
    admin/                     client, SSE client, metrics parser, ring buffer, Zustand store, hooks
    lab/                       request sender, allowlist, scenarios, measured/inferred stage map
    components/                ui primitives, data, viz (pipeline, topology, burst, circuit, uPlot), nav
    pages/                     marketing home, console surfaces
    motion/                    GSAP registration, motion tokens, reduced-motion hook
    styles/                    Tailwind v4 theme tokens and base styles
  e2e later                    Playwright + axe are not wired yet (see limitations)
```

## Deviations and known limitations

- The console plan proposed pnpm workspaces and a shared `packages/config-schema`. This repo uses `backend/` + `frontend/`; the validator calls the gateway's `POST /admin/config/validate`, so it uses the exact same parser and cannot drift from the boot errors.
- No CodeMirror: the YAML view is read-only, and validation uses a plain textarea. No Storybook or Playwright suite yet; the router has a jsdom smoke test and the core logic is covered by Vitest.
- The landing story uses scroll-triggered reveals rather than a pinned scrub + Lenis; it remains reduced-motion safe.
- The console has no separate private admin port. It relies on nginx network placement plus the admin token. A production deployment should put `/admin`, `/health` and `/metrics` on a private listener.
- Chaos is implemented as a demo-gated admin proxy (`/admin/chaos`) rather than a separate lab-api service. Traffic generation uses the uncached `/whoami` route.
- Breaker and health state remain per gateway process; rate limits and cache are shared in Redis.
- Routes register at boot; config changes need a rolling restart. No hot reload.
- The route `timeoutMs` is a response-headers deadline; body timeouts come from the undici pool.
- No internal signed token, mTLS to upstreams, WebSocket/SSE passthrough, or shared breaker state.
- The console bundle is ~719 KB minified (243 KB gzip); route-level code splitting is the next step.
