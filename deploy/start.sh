#!/bin/sh
# Starts the demo upstreams, the gateway, redis and nginx in one container.
#
# Render assigns the public port through $PORT; nginx listens on it and forwards
# the gateway paths to 127.0.0.1:8080. The gateway keeps its own port so the
# upstream URLs in config/gateway.yaml stay valid.
set -e

PUBLIC_PORT="${PORT:-10000}"
sed -i "s/__PORT__/${PUBLIC_PORT}/" /etc/nginx/conf.d/render.conf

echo "starting redis"
redis-server \
  --bind 127.0.0.1 \
  --port 6379 \
  --save '' \
  --appendonly no \
  --maxmemory 32mb \
  --maxmemory-policy allkeys-lru &
REDIS_PID=$!

echo "starting demo upstreams (users 3001/3002, orders 3010, auth 3003)"
node node_modules/tsx/dist/cli.mjs scripts/dev-demo.ts &
DEMOS_PID=$!

# The auth service publishes its JWKS from the same process tree; give the
# upstreams a moment so the gateway's first health checks do not fail.
sleep 3

echo "starting gateway on 8080"
PORT=8080 HOST=0.0.0.0 node dist/server.js &
GATEWAY_PID=$!

nginx -g 'daemon off;' &
NGINX_PID=$!

stop() {
  kill -TERM "${NGINX_PID}" "${GATEWAY_PID}" "${DEMOS_PID}" "${REDIS_PID}" 2>/dev/null || true
}
trap stop TERM INT

wait "${NGINX_PID}"
