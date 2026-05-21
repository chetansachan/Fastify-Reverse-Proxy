import Fastify, { type FastifyInstance } from 'fastify';
import type { AddressInfo } from 'node:net';

export interface Chaos {
  failRate: number;
  delayMs: number;
}

export interface TestUpstream {
  name: string;
  url: string;
  app: FastifyInstance;
  callCount(path?: string): number;
  setChaos(chaos: Partial<Chaos>): void;
  close(): Promise<void>;
}

const UNCOUNTED = new Set(['/health', '/stats', '/chaos']);

export async function startUpstream(name = 'upstream-1'): Promise<TestUpstream> {
  const app = Fastify({ logger: false });
  const chaos: Chaos = { failRate: 0, delayMs: 0 };
  const counters = new Map<string, number>();
  let total = 0;

  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));

  app.addHook('onRequest', async (request) => {
    const path = (request.url.split('?')[0] ?? request.url);
    if (UNCOUNTED.has(path)) return;
    counters.set(path, (counters.get(path) ?? 0) + 1);
    total += 1;
    if (chaos.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, chaos.delayMs));
    }
    if (Math.random() < chaos.failRate) {
      const error = new Error('chaos failure') as Error & { statusCode?: number };
      error.statusCode = 500;
      throw error;
    }
  });

  const json = (body: Buffer | null | undefined): unknown => {
    if (!body || body.length === 0) return null;
    try {
      return JSON.parse(body.toString('utf8'));
    } catch {
      return body.toString('utf8');
    }
  };

  app.get('/health', async () => ({ ok: true, instance: name }));

  app.get('/stats', async () => ({ name, total, counters: Object.fromEntries(counters) }));

  app.post('/chaos', async (request) => {
    const body = json(request.body as Buffer) as Partial<Chaos> | null;
    if (body && typeof body.failRate === 'number') chaos.failRate = body.failRate;
    if (body && typeof body.delayMs === 'number') chaos.delayMs = body.delayMs;
    return { ...chaos };
  });

  app.get('/whoami', async (request) => ({
    instance: name,
    method: request.method,
    url: request.url,
    userId: request.headers['x-user-id'] ?? null,
    roles: request.headers['x-user-roles'] ?? null,
    requestId: request.headers['x-request-id'] ?? null,
    gatewayRoute: request.headers['x-gateway-route'] ?? null,
    forwardedFor: request.headers['x-forwarded-for'] ?? null,
    authorization: request.headers.authorization ?? null,
    headers: request.headers,
  }));

  app.get('/users', async () => ({ instance: name, users: ['1', '2'] }));

  app.get('/users/:id', async (request) => {
    const { id } = request.params as { id: string };
    return {
      id,
      name: id === '1' ? 'Ada' : 'Grace',
      instance: name,
      userId: request.headers['x-user-id'] ?? null,
    };
  });

  app.post('/users', async (request, reply) => {
    reply.code(201);
    return { instance: name, created: json(request.body as Buffer), userId: request.headers['x-user-id'] ?? null };
  });

  app.get('/orders/:id', async (request) => {
    const { id } = request.params as { id: string };
    return { id, total: 42, instance: name, userId: request.headers['x-user-id'] ?? null };
  });

  app.get('/cacheable', async (request) => ({
    instance: name,
    userId: request.headers['x-user-id'] ?? null,
    url: request.url,
    call: counters.get('/cacheable') ?? 0,
  }));

  app.get('/no-store', async (_request, reply) => {
    reply.header('cache-control', 'no-store');
    return { instance: name, value: Math.random() };
  });

  app.get('/set-cookie', async (_request, reply) => {
    reply.header('set-cookie', 'session=abc; HttpOnly');
    return { instance: name, value: Math.random() };
  });

  app.get('/etag', async (_request, reply) => {
    reply.header('etag', '"v1"');
    return { instance: name, etag: true };
  });

  app.get('/binary', async (_request, reply) => {
    reply.type('application/octet-stream');
    return Buffer.from(Array.from({ length: 256 }, (_value, index) => index));
  });

  const echo = async (request: { method: string; url: string; headers: Record<string, unknown>; body?: unknown }) => {
    const body = request.body as Buffer | undefined;
    return {
      method: request.method,
      url: request.url,
      headers: request.headers,
      bodyLength: body?.length ?? 0,
      body: body ? body.toString('base64') : null,
      contentLength: request.headers['content-length'] ?? null,
    };
  };

  app.get('/echo', echo);
  app.post('/echo', echo);
  app.put('/echo', echo);
  app.patch('/echo', echo);
  app.delete('/echo', echo);

  app.get('/slow', async (request) => {
    const query = request.query as { ms?: string };
    const ms = Number(query.ms ?? 100);
    await new Promise((resolve) => setTimeout(resolve, ms));
    return { instance: name, sleptMs: ms };
  });

  app.get('/fail', async (_request, reply) => {
    reply.code(500);
    return { instance: name, error: 'fail' };
  });

  app.get('/big', async (request) => {
    const query = request.query as { bytes?: string };
    const bytes = Number(query.bytes ?? 1024);
    return Buffer.alloc(bytes, 7);
  });

  await app.listen({ port: 0, host: '127.0.0.1' });
  const port = (app.server.address() as AddressInfo).port;

  return {
    name,
    url: `http://127.0.0.1:${port}`,
    app,
    callCount(path?: string) {
      return path === undefined ? total : (counters.get(path) ?? 0);
    },
    setChaos(partial: Partial<Chaos>) {
      if (typeof partial.failRate === 'number') chaos.failRate = partial.failRate;
      if (typeof partial.delayMs === 'number') chaos.delayMs = partial.delayMs;
    },
    async close() {
      await app.close();
    },
  };
}
