import { Redis } from 'ioredis';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import type { GatewayConfig } from '../../src/config/types.js';
import { makeConfig, type FixtureOptions } from './config.js';

export interface TestGateway {
  app: FastifyInstance;
  config: GatewayConfig;
  redis: Redis;
  close(): Promise<void>;
}

export interface StartGatewayOptions extends FixtureOptions {
  waitForRedis?: boolean;
  redis?: Redis;
}

async function createRedis(url: string): Promise<Redis> {
  const client = new Redis(url, {
    connectTimeout: 1_000,
    commandTimeout: 500,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    retryStrategy: (times: number) => Math.min(times * 100, 1_000),
  });
  client.on('error', () => {});
  return client;
}

async function waitForRedis(client: Redis, timeoutMs = 5_000): Promise<void> {
  if (client.status === 'ready') return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Redis did not become ready in time')), timeoutMs);
    client.once('ready', () => {
      clearTimeout(timer);
      resolve();
    });
    client.once('error', () => {
      clearTimeout(timer);
      reject(new Error('Redis connection failed'));
    });
  });
}

export async function startGateway(options: StartGatewayOptions): Promise<TestGateway> {
  const config = makeConfig(options);
  const redis = options.redis ?? (await createRedis(config.redis.url));
  if (options.waitForRedis !== false) {
    await waitForRedis(redis);
  }

  const app = await buildApp({ config, redis });
  await app.ready();

  return {
    app,
    config,
    redis,
    async close() {
      await app.close();
    },
  };
}

export function bearer(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}
