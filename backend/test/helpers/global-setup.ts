import { RedisContainer } from '@testcontainers/redis';

export default async function setup(): Promise<() => Promise<void>> {
  try {
    const container = await new RedisContainer('redis:7-alpine').start();
    process.env.TEST_REDIS_URL = container.getConnectionUrl();
    process.env.TEST_REDIS_CONTAINER = container.getId();
    return async () => {
      await container.stop();
    };
  } catch (error) {
    console.warn(`[tests] Redis testcontainer unavailable, integration tests will be skipped: ${String(error)}`);
    process.env.TEST_REDIS_URL = '';
    return async () => {};
  }
}
