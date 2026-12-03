import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { createKeyPair, jwks, signJwt } from '../shared/jwt.js';

const app = Fastify({ logger: true });
const instance = process.env.INSTANCE_NAME ?? 'auth-1';
const issuer = process.env.JWT_ISSUER ?? 'https://auth.example.local';
const audience = process.env.JWT_AUDIENCE ?? 'gateway';
const port = Number(process.env.PORT ?? 3003);

const keys = createKeyPair(process.env.JWT_KID ?? 'auth-demo-key');

app.get('/health', async () => ({ status: 'ok', instance }));

// The gateway probes auth-service at /auth/health (its route prefix + probe
// path), so answer on both paths.
app.get('/auth/health', async () => ({ status: 'ok', instance }));

app.get('/.well-known/jwks.json', async () => jwks(keys.publicKey, keys.kid));

app.post('/auth/login', async (request) => {
  const body = (request.body ?? {}) as {
    sub?: string;
    roles?: string[];
    email?: string;
    expiresIn?: number;
    audience?: string;
  };
  const now = Math.floor(Date.now() / 1000);
  const expiresIn = typeof body.expiresIn === 'number' ? body.expiresIn : 3_600;
  const token = signJwt(
    {
      iss: issuer,
      aud: body.audience ?? audience,
      sub: body.sub ?? `u_${randomUUID().slice(0, 8)}`,
      roles: body.roles ?? ['customer'],
      email: body.email,
      iat: now,
      exp: now + expiresIn,
      jti: randomUUID(),
    },
    { privateKey: keys.privateKey, kid: keys.kid },
  );
  return { token, tokenType: 'Bearer', expiresIn };
});

// Serverless functions import this module for its handler; only standalone runs bind a port.
if (process.env.VERCEL === undefined) {
  await app.listen({ port, host: '0.0.0.0' });
}

export { app };
