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
