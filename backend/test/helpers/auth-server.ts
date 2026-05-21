import Fastify from 'fastify';
import type { AddressInfo } from 'node:net';
import { claimsFor, generateKeys, jwksFor, signToken, type SignOptions, type TestKeys } from './jwt.js';

export interface AuthServer {
  url: string;
  jwksUrl: string;
  issuer: string;
  audience: string;
  keys: TestKeys;
  mint(claims?: Record<string, unknown>, options?: SignOptions): string;
  close(): Promise<void>;
}

export async function startAuthServer(options: { issuer?: string; audience?: string } = {}): Promise<AuthServer> {
  const issuer = options.issuer ?? 'https://auth.test.local';
  const audience = options.audience ?? 'gateway';
  const keys = generateKeys('test-auth-key');

  const app = Fastify({ logger: false });
  app.get('/.well-known/jwks.json', async () => jwksFor(keys));
  app.get('/health', async () => ({ ok: true }));

  await app.listen({ port: 0, host: '127.0.0.1' });
  const port = (app.server.address() as AddressInfo).port;
  const url = `http://127.0.0.1:${port}`;

  return {
    url,
    jwksUrl: `${url}/.well-known/jwks.json`,
    issuer,
    audience,
    keys,
    mint(claims = {}, signOptions = {}) {
      return signToken(claimsFor(claims, { issuer, audience }), { keys, ...signOptions });
    },
    async close() {
      await app.close();
    },
  };
}
