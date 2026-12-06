# Fastify Reverse Proxy + Gateway Console

**Live:** <https://fastify-gateway.onrender.com>

Hosted on Render's free tier - the first request after the service has been idle takes about 30 seconds to wake.


## What is this?

This is an **API gateway** — a single server that sits in front of your backend services. Every
client request goes to the gateway first, and the gateway decides whether to let it through,
handles login and permissions, applies rate limits and caching, and then forwards the request to
the right backend service. It never looks inside the request body; it only moves bytes.

Next to it is a **web console** that shows what the gateway is doing: which request was blocked and
at which step, which backend copy answered, whether the answer came from cache, and which services
are healthy. The repo has two parts: `backend/` (Fastify 5 gateway, Redis cache and limits, demo
services, tests) and `frontend/` (React 19 + Vite console).

## Why you'd use it

Without a gateway, every client must know every service address, and every service must
re-implement login, permissions, rate limits and caching. With a gateway, clients call one address
and the rules live in one YAML file:

```
Before                                     After
client ──► users:3001   (login? limits?)   client ──► gateway:8080 ──► users      (2 copies)
client ──► orders:3010  (login? limits?)                         └─► orders
client ──► auth:3003    (login? limits?)                         └─► auth
```

## What you'll see in the console

The console follows one request from the browser to the backend and back: **client → reverse
proxy → cache → upstream → response**.

| Page | URL | What it is |
|---|---|---|
| **Trace** | `/` | The five hops of one real request, an explanation of the hop that decided it, step-by-step timings, and first call vs repeat call |
| **Traffic** | `/traffic` | Key numbers (requests, errors, cache hit rate, p95 latency) and a live list of requests as they happen |
| **Services** | `/services` | Which backend services are up or down, plus buttons to break and restore demo instances |
| **Settings** | `/settings` | The configured routes, cache clearing, and the raw YAML with a validator |
| *Start here* | `/start` | Plain-language explanation of the app, live gateway status, how to run it |
| *Free-form lab* | `/lab` | Send any method, path, token and body; two burst experiments (rate limit, round robin) |

Old URLs redirect: `/try` → `/`; `/ops`, `/ops/logs`, `/ops/metrics` → `/traffic`;
`/ops/upstreams`, `/chaos` → `/services`; `/ops/routes`, `/ops/cache`, `/config` → `/settings`.

## Run it

You need **Node.js 22 or newer** and **Docker** (for Redis, and for everything in option A).

### Option A — Docker Compose (everything at once)

```bash
docker compose up --build
```

- Console: <http://localhost:5173>
- Gateway: <http://localhost:8080>

This starts Redis, the gateway, four demo services (users ×2, orders, auth) and the console. Only
the gateway and the console publish ports; the demo services are reachable **only** from inside the
Docker network, which is the point of a gateway.

Compose sets `ADMIN_TOKEN=demo-admin-token`, and the console uses that token by default. If your
gateway uses a different token, click **Admin token** in the console header and paste it.

### Option B — local development

Redis is needed for the cache and rate limits. Without it the gateway still starts, but caching is
bypassed and rate limits fail open:

```bash
docker run -d --rm -p 6379:6379 redis:7-alpine
```

Terminal 1 — demo services, then the gateway:

```bash
cd backend
npm install
npm run demo     # users 3001 and 3002, orders 3010, auth 3003
npm run dev      # gateway on 8080
```

Terminal 2 — the console:

```bash
cd frontend
npm install
npm run dev      # console on 5173, proxying /admin, /users, /orders, /auth, ... to 8080
```

On a plain local run no admin token is set, so the console can reach the admin endpoints without
one; the token it sends by default (`demo-admin-token`) is ignored.

## Try it: a worked example

These commands talk to the gateway directly, so they work with both options. Run steps 2 and 3
within 30 seconds of each other for the cache part.

### 1. Log in and get a token

The gateway proxies `POST /auth/login` to the demo auth service, which signs a JWT.

```bash
TOKEN=$(curl -s -X POST http://localhost:8080/auth/login \
  -H 'content-type: application/json' \
  -d '{"sub":"u_demo","roles":["customer"]}' | jq -r .token)
```

PowerShell:

```powershell
$login = Invoke-RestMethod -Method Post -Uri http://localhost:8080/auth/login `
  -ContentType 'application/json' -Body '{"sub":"u_demo","roles":["customer"]}'
$token = $login.token
$token
```

`jq` is optional — you can read the token out of the raw JSON by hand.

### 2. Call a protected service

```bash
curl -i -H "authorization: Bearer $TOKEN" http://localhost:8080/users/1
```

```powershell
$headers = @{ Authorization = "Bearer $token" }
$r1 = Invoke-WebRequest -Uri http://localhost:8080/users/1 -Headers $headers
$r1.Content
$r1.Headers['x-cache']    # MISS
```

The body is the user record from the users service. Look for `x-cache: MISS`: the gateway had no
copy, so it called the backend. `instance` in the body and `x-request-id` in the headers tell you
which backend copy served it.

### 3. Call the same URL again — MISS becomes HIT

```bash
curl -i -H "authorization: Bearer $TOKEN" http://localhost:8080/users/1
```

```powershell
$r2 = Invoke-WebRequest -Uri http://localhost:8080/users/1 -Headers $headers
$r2.Headers['x-cache']    # HIT
$r2.Headers['age']        # seconds since the cached copy was stored
```

Now it says `x-cache: HIT` with an `age` header and the backend was **not** called. The entry is
cached per user (`vary: [user]`) and expires after 30 seconds.

### 4. Call it with no token

```bash
curl -i http://localhost:8080/users/1
```

```powershell
try { Invoke-WebRequest -Uri http://localhost:8080/users/1 }
catch { $_.Exception.Response.StatusCode.value__; $_.ErrorDetails.Message }
```

You get `401` with `{"code":"INVALID_TOKEN","message":"Missing bearer token"}` and
`x-gateway-error: true`: the request was refused at the **Authentication** step and never reached a
backend service. Open the console's **Trace** page and press *No token* to see the same refusal
drawn as a hop path that stops at the proxy.

## How it works

### The request pipeline

Every request walks these steps in order. Cheap checks run before expensive ones.

1. **Request context** — validates or assigns the request id and strips client-supplied
   `x-user-*`, `x-internal-*` and `x-gateway-*` headers, so a client cannot claim an identity.
2. **Load shedding** — `@fastify/under-pressure` answers `503` early if the process is overloaded.
3. **CORS** — preflight requests are answered before any auth work.
4. **IP rate limit** — a loose pre-auth limit that stops floods.
5. **Route match** — the Fastify router matches the path against the configured route prefixes.
6. **Authentication** — `@fastify/jwt` checks signature, issuer, audience and pinned algorithms,
   plus an optional denylist.
7. **Authorization** — a coarse role check for the route.
8. **Route rate limit** — per-user or per-IP fixed window in Redis, applied **after** auth.
9. **Body guard** — the byte limit is enforced while the body streams in.
10. **Cache lookup** — Redis, per-user keys by default. A hit replies here and stops.
11. **Proxy** — pick a backend instance, check its circuit breaker, stream with `reply.from`.
12. **Response shaping** — hop-by-hop and unsafe headers are filtered.
13. **Output headers** — `x-request-id`, `x-cache`, and the lab trace header.
14. **Accounting** — Prometheus metrics, one access log line, and the live event stream the
    console reads.

Two ordering rules matter: authorization runs **before** the cache, so an unauthorized caller can
never be handed someone else's cached response; and backends can trust the identity headers only
because the gateway strips the client's own copies and the backends are unreachable except through
the gateway.

### Backends (upstreams)

An **upstream** is a pool of one or more **instances** (the actual service URLs). The gateway picks
an instance with round-robin, least-connections or weighted balancing, and health-checks each one on
an interval. Each instance has its own **circuit breaker**: after enough failures in a rolling
window it opens, stops sending traffic there, then lets a few probes through (half-open) before
closing again. Retries are limited to `GET` and `HEAD`, only happen before response bytes are sent,
and are capped by a budget (10%, floor 10).

### Caching

- Key: `gw:cache:v1:{routeId}:{version}:{method}:{sha1(path+sortedQuery)}:{varyHash}`.
- Authenticated routes are cached **per user** by default; sharing needs an explicit `vary: [none]`.
  Anonymous requests on a per-user route bypass the cache instead of sharing one bucket.
- `Set-Cookie`, `no-store` / `private` / `no-cache`, `Vary: *` and event streams are never stored.
- Bodies are teed through a bounded transform, so clients never wait for the Redis write.
- Concurrent misses are coalesced in one process; writes bump a per-route version counter, which is
  what cache invalidation does. `staleIfError` covers backend `5xx` as well as connection failures.

### Rate limits and configuration

Rate limits are per route in Redis, using a fixed window via a Lua script: a loose limit per IP
before auth and a per-user or per-IP budget after auth. `backend/config/gateway.yaml` is the demo
config, `gateway.example.yaml` the documented template, and `gateway.loadtest.yaml` raises the
limits for benchmarking. Everything is validated at boot with TypeBox, then semantic checks reject
unknown upstreams, overlapping routes, unsafe JWT algorithms, roles on routes without
`auth: required`, per-user caching without auth, and cache settings on non-idempotent routes.
Durations use `ms/s/m/h`; sizes use `B/KB/MB/GB`. `server.trustProxy` takes trusted
addresses/CIDRs, or `true` only behind a known boundary; numeric hop counts are rejected because a
direct client could spoof enough `X-Forwarded-For` entries.

### When something fails

| Dependency | Behavior |
|---|---|
| Redis down, cache | miss + `x-cache: BYPASS` |
| Redis down, limiters | fail open |
| Redis down, denylist | configurable, defaults closed |
| No usable instance / circuit open | `503` + `Retry-After`, or a stale cached response |
| Backend timeout / refused | `504` / `502`, no internal details leaked |
| Backend `4xx` / `5xx` | passed through untouched |

## Admin endpoints

| Endpoint | Purpose |
|---|---|
| `GET /livez` | process is up |
| `GET /readyz` | initial probes done, Redis state, not shutting down |
| `GET /health` | aggregated upstream/instance/breaker state |
| `GET /metrics` | Prometheus text |
| `GET /admin/upstreams` | breaker and health snapshot |
| `GET /admin/config` | parsed, secret-free config |
| `GET /admin/config/yaml` | the running config rendered back as YAML |
| `POST /admin/config/validate` | validate YAML with the real parser |
| `GET /admin/events` | SSE access-log stream (sanitized, hashed user ids) |
| `POST /admin/cache/invalidate` | bump a route's cache version |
| `GET /admin/chaos` | demo instances and current chaos state (demo mode only) |
| `POST /admin/chaos` | forward chaos to a private demo instance (demo mode only) |

With `admin.token` / `ADMIN_TOKEN` set, everything except `/livez` and `/readyz` requires an
`x-admin-token` header. Demo chaos controls are also gated by `admin.demoMode`, which is `false` in
the production template. When a request carries `x-gateway-lab: true` and demo mode is on, the
gateway returns `x-gateway-trace` with the per-stage outcome:

```
context=ok;rl_ip=ok;route=users;auth=ok;rl=ok:99;cache=miss;instance=http://127.0.0.1:3001;upstream=200
```

## Testing

```bash
cd backend && npm test      # unit + integration (integration uses a real Redis via Testcontainers)
cd frontend && npm test     # unit tests plus a real-router smoke test
```

Backend integration suites skip themselves when Docker / Testcontainers is unavailable. Frontend
tests cover the six-step explanation shown in the console, the request-stage mapping, Prometheus
parsing, bounded buffers, the request allowlist, redaction and the router (including the old-URL
redirects). For types and lint, run `npm run typecheck` and `npm run lint` in either package.

## Measured overhead

`backend/scripts/load.ts` compares direct-to-backend traffic with traffic through the gateway using
autocannon. On one shared Windows laptop running autocannon, four demo services, Redis and the
gateway on the same CPU:

| Scenario | Throughput | p50 | p99 |
|---|---|---|---|
| Direct `/whoami` (25 connections) | 9,429 rps | 2 ms | 4 ms |
| Gateway, authenticated `/whoami` (25 connections) | 1,398 rps | 16 ms | 32 ms |
| Gateway, public route (25 connections) | 1,656 rps | 14 ms | 23 ms |
| Single connection | 7,051 vs 1,747 rps | — | — |

The single-connection figures imply roughly **0.4 ms of gateway overhead per request** (cached JWKS
verification, two Redis limiter calls, one undici hop). The 25-connection figures are
queueing-dominated on a shared machine; use `CONFIG_PATH=config/gateway.loadtest.yaml`.

## Project layout

```
backend/
  src/
    app.ts, server.ts     buildApp() factory + process lifecycle
    config/               schema, loader, semantic validation, env
    plugins/              request context, redis, security, auth, limits, cache, upstreams, metrics, events, errors
    gateway/              route registrar, proxy, headers, path, policy hooks
    upstream/             instances, balancers, breaker, health checker, retry budget
    cache/                store, keys, cacheability, single-flight, streaming tee
    rate-limit/           Redis fixed-window limiter for per-route tiers
    admin/                health, metrics, config, SSE, cache invalidation, demo chaos
    observability/        logger, prom-client metrics, access event bus
  config/                 gateway.yaml, example, load-test config
  demo/                   users (2 replicas), orders, auth (RS256 + JWKS)
  scripts/                dev-demo, load test, token minting
  test/                   unit, integration, helpers, Redis global setup
frontend/
  src/
    admin/                API client, SSE client, metrics parser, Zustand store
    lab/                  request sender, hop builder, stage explanation
    pages/                Trace, Live traffic, Services, Settings, Start here, Free-form lab
    components/, styles/  shared UI pieces, dark Tailwind v4 theme tokens
```

## Terminology

| Term | Plain meaning |
|---|---|
| Gateway / reverse proxy | One server that receives every request first and forwards it to the right backend |
| Upstream | A logical backend service the gateway forwards to, made of one or more instances |
| Instance | One running copy of a backend service, identified by its URL |
| Route | A config rule mapping a path prefix (e.g. `/users`) to an upstream, with its auth, rate limit and cache settings |
| Circuit breaker | A per-instance switch that stops sending traffic to a failing instance for a while |
| Cache HIT / MISS | HIT: the gateway already had the answer and replied without calling the backend. MISS: it had to call the backend |
| Rate limit | A cap on how many requests a user or IP may make in a time window |
| Admin plane | The `/admin/*`, `/health` and `/metrics` endpoints the console reads; not in the public route table |

## Known limitations

- The console is internal tooling with no separate private admin port; it relies on nginx network
  placement plus the admin token. Production should put `/admin`, `/health` and `/metrics` on a
  private listener.
- Routes register at boot; config changes need a rolling restart, with no hot reload. Breaker and
  health state are per gateway process, while rate limits and the cache are shared in Redis.
- No mTLS or signed token between gateway and backends, no WebSocket/SSE passthrough, and no shared
  breaker state across processes. The route `timeoutMs` is a response-headers deadline; body
  timeouts come from the undici pool.
- Chaos is a demo-gated admin proxy rather than a separate lab service.
- No Storybook or Playwright suite yet; the router has a jsdom smoke test and core logic is covered
  by Vitest. The console bundle is ~499 KB minified (157 KB gzip) and the stylesheet ~36 KB.
