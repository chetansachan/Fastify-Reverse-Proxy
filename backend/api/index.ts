import type { IncomingMessage, ServerResponse } from 'node:http';
import { loadConfig } from '../src/config/load.js';
import { loadEnv } from '../src/config/env.js';
import { buildLoggerOptions } from '../src/observability/logger.js';
import { buildApp } from '../src/app.js';

// Vercel invokes this function for every request. The application itself stays
// transport-agnostic; the standalone listener remains in src/server.ts for
// local development and Docker.
const env = loadEnv();
const appPromise = buildApp({
  config: loadConfig({ path: env.CONFIG_PATH }),
  logger: buildLoggerOptions(env.LOG_LEVEL),
});

export default async function handler(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const app = await appPromise;
  await app.ready();
  app.server.emit('request', request, response);
}