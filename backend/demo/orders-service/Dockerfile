FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY demo/orders-service ./demo/orders-service
USER node
CMD ["node", "--import", "tsx", "demo/orders-service/index.ts"]
