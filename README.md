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
