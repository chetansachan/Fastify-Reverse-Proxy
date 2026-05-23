FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY demo/shared ./demo/shared
COPY demo/users-service ./demo/users-service
USER node
CMD ["node", "--import", "tsx", "demo/users-service/index.ts"]
