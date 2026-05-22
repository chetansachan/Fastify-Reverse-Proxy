import { createSign, generateKeyPairSync, type KeyObject } from 'node:crypto';

export interface KeyPair {
  privateKey: KeyObject;
  publicKey: KeyObject;
  kid: string;
}

export function base64url(value: Buffer | string): string {
  return Buffer.from(value).toString('base64url');
}

export function createKeyPair(kid = 'demo-key'): KeyPair {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { privateKey, publicKey, kid };
}

export function signJwt(
  claims: Record<string, unknown>,
  options: { privateKey: KeyObject; kid: string; algorithm?: 'RS256' },
): string {
  const header = { alg: options.algorithm ?? 'RS256', typ: 'JWT', kid: options.kid };
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  const signer = createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  return `${signingInput}.${signer.sign(options.privateKey).toString('base64url')}`;
}

export function jwks(publicKey: KeyObject, kid: string): { keys: Record<string, unknown>[] } {
  const jwk = publicKey.export({ format: 'jwk' }) as { n?: string; e?: string };
  return {
    keys: [{ kty: 'RSA', n: jwk.n, e: jwk.e, kid, alg: 'RS256', use: 'sig' }],
  };
}
