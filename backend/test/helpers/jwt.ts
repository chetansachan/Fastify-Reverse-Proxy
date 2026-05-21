import { createHmac, createSign, generateKeyPairSync, type KeyObject } from 'node:crypto';

export interface TestKeys {
  privateKey: KeyObject;
  publicKey: KeyObject;
  kid: string;
}

export interface SignOptions {
  keys?: TestKeys;
  kid?: string;
  algorithm?: 'RS256' | 'none' | 'HS256';
}

export function generateKeys(kid = 'test-key'): TestKeys {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { privateKey, publicKey, kid };
}

function b64(value: Buffer | string): string {
  return Buffer.from(value).toString('base64url');
}

export function signToken(claims: Record<string, unknown>, options: SignOptions = {}): string {
  const keys = options.keys ?? generateKeys();
  const kid = options.kid ?? keys.kid;
  const algorithm = options.algorithm ?? 'RS256';
  const header = { alg: algorithm, typ: 'JWT', kid };
  const signingInput = `${b64(JSON.stringify(header))}.${b64(JSON.stringify(claims))}`;

  if (algorithm === 'none') {
    return `${signingInput}.`;
  }

  if (algorithm === 'HS256') {
    const secret = keys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const signature = createHmac('sha256', secret).update(signingInput).digest();
    return `${signingInput}.${signature.toString('base64url')}`;
  }

  const signer = createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  return `${signingInput}.${signer.sign(keys.privateKey).toString('base64url')}`;
}

export function jwksFor(keys: TestKeys): { keys: Record<string, unknown>[] } {
  const jwk = keys.publicKey.export({ format: 'jwk' }) as { n?: string; e?: string };
  return {
    keys: [{ kty: 'RSA', n: jwk.n, e: jwk.e, kid: keys.kid, alg: 'RS256', use: 'sig' }],
  };
}

export function claimsFor(
  overrides: Record<string, unknown> = {},
  options: { issuer?: string; audience?: string } = {},
): Record<string, unknown> {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: options.issuer ?? 'https://auth.test.local',
    aud: options.audience ?? 'gateway',
    sub: 'u_test',
    roles: ['customer'],
    iat: now,
    exp: now + 3_600,
    jti: `jti-${Math.random().toString(36).slice(2)}`,
    ...overrides,
  };
}
