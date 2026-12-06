# Single-image deployment for Render: the gateway, the four demo upstreams,
# redis and the console all live in one container, so every request the console
# makes is same-origin (no CORS, no cross-service DNS, one free instance).
#
#   build stages: frontend (vite) + backend (tsc)
#   runtime:      node + nginx + redis, started by deploy/start.sh

FROM node:22-bookworm-slim AS frontend
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM node:22-bookworm-slim AS backend
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
RUN npm ci
COPY backend/tsconfig.json backend/tsconfig.build.json ./
COPY backend/src ./src
RUN npm run build

FROM node:22-bookworm-slim AS runtime
RUN apt-get update \
  && apt-get install -y --no-install-recommends nginx redis-server ca-certificates \
  && rm -rf /var/lib/apt/lists/* /etc/nginx/sites-enabled/default

WORKDIR /app
ENV NODE_ENV=production

# tsx is a production dependency because the demo upstreams are run from their
# TypeScript sources; the gateway itself runs compiled output.
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY backend/demo ./demo
COPY backend/scripts/dev-demo.ts ./scripts/dev-demo.ts
COPY backend/config ./config
COPY --from=backend /app/dist ./dist
COPY --from=frontend /app/dist /usr/share/nginx/html

COPY deploy/nginx.conf /etc/nginx/conf.d/render.conf
COPY deploy/start.sh /app/start.sh
RUN chmod +x /app/start.sh

EXPOSE 10000
CMD ["/app/start.sh"]
