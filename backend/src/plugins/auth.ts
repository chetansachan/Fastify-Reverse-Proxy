// [fastify-proxy]: draft implementation v1
import fp from 'fastify-plugin';
import jwt from '@fastify/jwt';
import type { FastifyRequest } from 'fastify';
import buildGetJwks from 'get-jwks';
import type { GatewayConfig, AccessClaims } from '../config/types.js';
import { GatewayError, UnauthorizedError } from '../shared/errors.js';

export default fp(
  async (app, opts: { config: GatewayConfig }) => {
    const auth = opts.config.auth;
    const jwksUrl = new URL(auth.jwksUrl);

    const jwks = buildGetJwks({
      jwksPath: jwksUrl.pathname,
      issuersWhitelist: [jwksUrl.origin],
      ttl: 5 * 60 * 1000,
    });

    type TokenHeader = { kid?: string; alg?: string };

    const pemCache = new Map<string, { pem: string; expiresAt: number }>();
    const PEM_TTL_MS = 5 * 60 * 1000;

    const publicKeyFor = async (alg: string | undefined, kid: string): Promise<string> => {
      const cacheKey = `${alg ?? 'default'}:${kid}`;
      const cached = pemCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.pem;
      }
      const pem = await jwks.getPublicKey({ domain: jwksUrl.origin, alg, kid });
      if (pemCache.size > 100) pemCache.clear();
      pemCache.set(cacheKey, { pem, expiresAt: Date.now() + PEM_TTL_MS });
      return pem;
    };

    await app.register(jwt, {
      decode: { complete: true },
      secret: async (_request: FastifyRequest, tokenOrHeader: TokenHeader | { header: TokenHeader }) => {
        const header = 'header' in tokenOrHeader ? tokenOrHeader.header : tokenOrHeader;
        if (!header.kid) {
          throw new UnauthorizedError('INVALID_TOKEN', 'Token header is missing kid');
        }
        return publicKeyFor(header.alg, header.kid);
      },
      verify: {
        algorithms: auth.algorithms as never,
        allowedIss: auth.issuer,
        allowedAud: auth.audience,
        clockTolerance: auth.clockToleranceSec,
        requiredClaims: ['sub', 'exp'],
      },
    });

    app.decorate('authenticate', async (request, _reply) => {
      const header = request.headers.authorization;
      if (!header || !header.startsWith('Bearer ')) {
        throw new UnauthorizedError('INVALID_TOKEN', 'Missing bearer token');
      }

      try {
        await request.jwtVerify();
      } catch (error) {
        const code = (error as { code?: string }).code;
        request.log.debug({ err: error, code }, 'token verification failed');
        if (code === 'FAST_JWT_EXPIRED' || code === 'FST_JWT_AUTHORIZATION_TOKEN_EXPIRED') {
          throw new UnauthorizedError('TOKEN_EXPIRED');
        }
        throw new UnauthorizedError('INVALID_TOKEN');
      }

      const user = request.user as AccessClaims | null;
      if (!user || typeof user.sub !== 'string') {
        throw new UnauthorizedError('INVALID_TOKEN');
      }

      request.gw!.userId = user.sub;

      if (!auth.denylist.enabled) return;
      const jti = user.jti;
      if (!jti) return;

      const key = `${opts.config.redis.keyPrefix}denylist:${jti}`;
      try {
        const denied = await app.redis.get(key);
        if (denied) {
          throw new UnauthorizedError('INVALID_TOKEN', 'Token has been revoked');
        }
      } catch (error) {
        if (error instanceof GatewayError) throw error;
        if (auth.denylist.failClosed) {
          throw new UnauthorizedError('AUTH_UNAVAILABLE', 'Token revocation store is unavailable');
        }
        app.log.warn({ err: error }, 'token denylist unavailable, failing open');
      }
    });
  },
  { name: 'auth' },
);
