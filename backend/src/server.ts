// [fastify-proxy]: draft implementation v1
import closeWithGrace from 'close-with-grace';
import { loadConfig } from './config/load.js';
import { ConfigError } from './config/errors.js';
import { loadEnv } from './config/env.js';
import { buildLoggerOptions } from './observability/logger.js';
import { buildApp } from './app.js';
import type { GatewayConfig } from './config/types.js';

function withEnvOverrides(config: GatewayConfig, env: ReturnType<typeof loadEnv>): GatewayConfig {
  return {
    ...config,
    server: {
      ...config.server,
      port: env.PORT,
      host: env.HOST,
    },
    redis: {
      ...config.redis,
      url: env.REDIS_URL,
    },
    admin: {
      ...config.admin,
      token: env.ADMIN_TOKEN ?? config.admin.token,
    },
  };
}

async function main(): Promise<void> {
  const env = loadEnv();

  let config: GatewayConfig;
  try {
    config = withEnvOverrides(loadConfig({ path: env.CONFIG_PATH }), env);
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(error.message);
    } else if (error instanceof Error) {
      console.error(error.message);
    } else {
      console.error(error);
    }
    process.exit(1);
  }

  const app = await buildApp({ config, logger: buildLoggerOptions(env.LOG_LEVEL) });

  const shutdown = closeWithGrace({ delay: 10_000 }, async ({ err }) => {
    if (err) {
      app.log.error({ err }, 'shutting down after an unhandled error');
    }
    app.isShuttingDown = true;
    await new Promise((resolve) => setTimeout(resolve, config.server.drainDelayMs));
    await app.close();
  });

  app.addHook('onClose', async () => {
    shutdown.uninstall();
  });

  await app.listen({ port: config.server.port, host: config.server.host });
  app.log.info(
    {
      port: config.server.port,
      host: config.server.host,
      routes: config.routes.length,
      upstreams: [...config.upstreams.keys()],
    },
    'gateway listening',
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
