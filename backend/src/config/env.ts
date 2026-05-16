import { Type } from '@sinclair/typebox';
import envSchema from 'env-schema';

const EnvSchema = Type.Object({
  NODE_ENV: Type.String({ default: 'development' }),
  PORT: Type.Integer({ minimum: 1, maximum: 65535, default: 8080 }),
  HOST: Type.String({ default: '0.0.0.0' }),
  CONFIG_PATH: Type.String({ default: './config/gateway.yaml' }),
  REDIS_URL: Type.String({ default: 'redis://127.0.0.1:6379' }),
  LOG_LEVEL: Type.String({ default: 'info' }),
  ADMIN_TOKEN: Type.Optional(Type.String({ minLength: 1 })),
});

export interface Env {
  NODE_ENV: string;
  PORT: number;
  HOST: string;
  CONFIG_PATH: string;
  REDIS_URL: string;
  LOG_LEVEL: string;
  ADMIN_TOKEN?: string;
}

export function loadEnv(data?: Record<string, unknown>): Env {
  return envSchema<Env>({
    schema: EnvSchema,
    dotenv: true,
    data,
  });
}
