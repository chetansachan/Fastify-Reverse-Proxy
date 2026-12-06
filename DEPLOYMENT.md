# Deployment

Hosted on [Render](https://render.com) free plan, region `oregon`, as **one** container:

| | |
| --- | --- |
| Service | `fastify-gateway` (Docker, web service) |
| URL | https://fastify-gateway.onrender.com |
| Guide | https://fastify-gateway.onrender.com/ |
| Live console | https://fastify-gateway.onrender.com/ops |
| Request lab | https://fastify-gateway.onrender.com/lab |
| Admin token | `demo-admin-token` (paste it in *Admin connection*) |

## What runs inside the container

`deploy/Dockerfile` builds the console (`vite`) and the gateway (`tsc`), then `deploy/start.sh` starts, in one image:

1. `redis-server` on `127.0.0.1:6379` (no persistence, 32 MB cap) - cache, rate limits, versions, denylist.
2. The four demo upstreams via `tsx`: users `3001` + `3002`, orders `3010`, auth `3003`.
3. The gateway (`node dist/server.js`) on `127.0.0.1:8080` with `config/gateway.yaml`.
4. nginx on Render's `$PORT`, serving the built console and proxying `/(admin|auth|users|orders|whoami|livez|readyz|health|metrics|nope)` to the gateway with buffering off, so the admin SSE stream (`/admin/events`) stays live.

Everything is same-origin, so the console needs no gateway URL (`VITE_GATEWAY_URL` stays unset) and there is no CORS hop. Hostnames never leave the container; nothing here points at a Vercel deployment.

## Environment variables

| Key | Value |
| --- | --- |
| `ADMIN_TOKEN` | `demo-admin-token` (guards the admin plane and `/metrics`) |
| `NODE_ENV` | `production` |
| `LOG_LEVEL` | `info` |
| `REDIS_URL` | `redis://127.0.0.1:6379` |
| `PORT` | injected by Render; nginx listens on it |

`config/gateway.yaml` keeps its `${USERS_1_URL}` / `${JWKS_URL}` defaults, which already point at the in-container upstreams.

## Verification

```bash
curl -s https://fastify-gateway.onrender.com/livez          # {"status":"ok"}
curl -s https://fastify-gateway.onrender.com/readyz         # {"status":"ok","redis":"ok"}
curl -s -H 'x-admin-token: demo-admin-token' \
  https://fastify-gateway.onrender.com/admin/upstreams      # 4 instances, all healthy

TOKEN=$(curl -s -X POST https://fastify-gateway.onrender.com/auth/login \
  -H 'content-type: application/json' -d '{"sub":"u_demo","roles":["customer"]}' | jq -r .token)
curl -s -H "authorization: Bearer $TOKEN" https://fastify-gateway.onrender.com/users/1
curl -s -H "authorization: Bearer $TOKEN" https://fastify-gateway.onrender.com/whoami
curl -s -X POST -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"total":42}' https://fastify-gateway.onrender.com/orders
```

Free instances sleep when idle; the first request afterwards takes 30-60 seconds. The URL does not expire.
