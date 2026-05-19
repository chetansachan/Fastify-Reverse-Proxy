import fp from 'fastify-plugin';
import { Redis } from 'ioredis';

export interface RedisPluginOptions {
  url?: string;
  client?: Redis;
}

export default fp(
  async (app, opts: RedisPluginOptions) => {
    const client =
      opts.client ??
      new Redis(opts.url ?? 'redis://127.0.0.1:6379', {
        connectTimeout: 1_000,
        commandTimeout: 500,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        lazyConnect: false,
        retryStrategy(times: number) {
          return Math.min(times * 200, 2_000);
        },
      });

    client.on('error', (error: Error) => {
      app.log.warn({ err: error }, 'redis connection error');
    });

    app.decorate('redis', client);

    app.addHook('onClose', async () => {
      try {
        await client.quit();
      } catch {
        client.disconnect();
      }
    });
  },
  { name: 'redis' },
);
