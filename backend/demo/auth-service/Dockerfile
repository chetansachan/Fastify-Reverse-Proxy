FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY demo/shared ./demo/shared
COPY demo/auth-service ./demo/auth-service
USER node
CMD ["node", "--import", "tsx", "demo/auth-service/index.ts"]
