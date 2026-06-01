// [fastify-proxy]: draft implementation v2
import { isBinaryContentType } from '../lib/redact';
import type { LabIdentity, LabRequestInput, LabResponse } from './types';

const BODY_LIMIT_BYTES = 256 * 1024;
const TOKEN_TTL_MS = 5 * 60 * 1000;
const sessionSuffix = Math.random().toString(36).slice(2, 8);

interface IdentitySpec {
  sub: string;
  roles: string[];
  expiresIn?: number;
  audience?: string;
}

const IDENTITIES: Record<Exclude<LabIdentity, 'none'>, IdentitySpec> = {
  customer: { sub: `u_lab_customer_${sessionSuffix}`, roles: ['customer'] },
  admin: { sub: `u_lab_admin_${sessionSuffix}`, roles: ['customer', 'admin'] },
  expired: { sub: `u_lab_expired_${sessionSuffix}`, roles: ['customer'], expiresIn: -60 },
  'wrong-audience': { sub: `u_lab_wrong_aud_${sessionSuffix}`, roles: ['customer'], audience: 'other-service' },
  'wrong-role': { sub: `u_lab_guest_${sessionSuffix}`, roles: ['guest'] },
};

interface CachedToken {
  token: string;
  expiresAt: number;
}

const tokenCache = new Map<LabIdentity, CachedToken>();

async function mintToken(identity: Exclude<LabIdentity, 'none'>, fresh: boolean): Promise<string> {
  if (!fresh) {
    const cached = tokenCache.get(identity);
    if (cached && cached.expiresAt > Date.now()) return cached.token;
  }

  const spec = IDENTITIES[identity];
  const response = await fetch('/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      sub: spec.sub,
      roles: spec.roles,
      expiresIn: spec.expiresIn,
      audience: spec.audience,
    }),
  });

  if (!response.ok) {
    throw new Error(`Could not mint a ${identity} token (${response.status})`);
  }

  const body = (await response.json()) as { token?: string };
  if (!body.token) throw new Error('Auth service did not return a token');

  if (identity !== 'expired') {
    tokenCache.set(identity, { token: body.token, expiresAt: Date.now() + TOKEN_TTL_MS });
  }
  return body.token;
}

async function readBodyCapped(
  response: Response,
): Promise<{ text: string; bytes: number; truncated: boolean }> {
  if (!response.body) {
    const text = await response.text();
    return {
      text: text.slice(0, BODY_LIMIT_BYTES),
      bytes: new TextEncoder().encode(text).byteLength,
      truncated: text.length > BODY_LIMIT_BYTES,
    };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  let truncated = false;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const remaining = BODY_LIMIT_BYTES - bytes;
    const chunk = value.byteLength > remaining ? value.subarray(0, Math.max(0, remaining)) : value;
    bytes += chunk.byteLength;
    text += decoder.decode(chunk, { stream: true });
    if (value.byteLength > remaining) {
      truncated = true;
      await reader.cancel();
      break;
    }
  }
  text += decoder.decode();
  return { text, bytes, truncated };
}

export async function getLabToken(identity: Exclude<LabIdentity, 'none'>): Promise<string> {
  return mintToken(identity, false);
}

export async function sendLabRequest(input: LabRequestInput): Promise<LabResponse> {
  const id = globalThis.crypto?.randomUUID?.() ?? `req-${Date.now()}-${Math.random()}`;
  const headers: Record<string, string> = {
    'x-gateway-lab': 'true',
    ...input.headers,
  };

  if (input.identity !== 'none') {
    try {
      const token = await mintToken(input.identity, Boolean(input.freshToken));
      headers.authorization = `Bearer ${token}`;
    } catch (error) {
      return {
        id,
        at: Date.now(),
        request: input,
        status: 0,
        statusText: 'Token error',
        ok: false,
        durationMs: 0,
        headers: {},
        bodyText: '',
        bodyBytes: 0,
        truncated: false,
        json: null,
        requestId: null,
        trace: null,
        serverTiming: null,
        networkError: error instanceof Error ? error.message : 'Could not mint a token',
      };
    }
  }

  const started = performance.now();
  try {
    const response = await fetch(input.path, {
      method: input.method,
      headers,
      body: input.body ? input.body : undefined,
    });
    const durationMs = performance.now() - started;
    const contentType = response.headers.get('content-type');

    const body = isBinaryContentType(contentType)
      ? { text: '', bytes: Number(response.headers.get('content-length') ?? 0), truncated: false }
      : await readBodyCapped(response);

    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, name) => {
      responseHeaders[name] = value;
    });

    let json: unknown = null;
    if (!body.truncated && contentType?.includes('json') && body.text) {
      try {
        json = JSON.parse(body.text);
      } catch {
        json = null;
      }
    }

    return {
      id,
      at: Date.now(),
      request: input,
      status: response.status,
      statusText: response.statusText,
      ok: response.ok,
      durationMs,
      headers: responseHeaders,
      bodyText: body.text,
      bodyBytes: body.bytes,
      truncated: body.truncated,
      json,
      requestId: response.headers.get('x-request-id'),
      trace: response.headers.get('x-gateway-trace'),
      serverTiming: response.headers.get('server-timing'),
    };
  } catch (error) {
    return {
      id,
      at: Date.now(),
      request: input,
      status: 0,
      statusText: 'Network error',
      ok: false,
      durationMs: performance.now() - started,
      headers: {},
      bodyText: '',
      bodyBytes: 0,
      truncated: false,
      json: null,
      requestId: null,
      trace: null,
      serverTiming: null,
      networkError: error instanceof Error ? error.message : 'No response from the gateway',
    };
  }
}

export async function sendMany(inputs: LabRequestInput[], concurrency = 10): Promise<LabResponse[]> {
  const results: LabResponse[] = [];
  for (let index = 0; index < inputs.length; index += concurrency) {
    const batch = inputs.slice(index, index + concurrency);
    const settled = await Promise.all(batch.map((input) => sendLabRequest(input)));
    results.push(...settled);
  }
  return results;
}
