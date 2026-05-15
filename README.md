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
