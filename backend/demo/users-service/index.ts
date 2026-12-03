import Fastify from 'fastify';

const app = Fastify({ logger: true });
const instance = process.env.INSTANCE_NAME ?? 'users-1';
const port = Number(process.env.PORT ?? 3001);

const chaos = { failRate: 0, latencyMs: 0, down: false };
let calls = 0;

app.get('/health', async (_request, reply) => {
  if (chaos.down) reply.code(503);
  return { status: chaos.down ? 'down' : 'ok', instance };
});

app.get('/stats', async () => ({ instance, calls, chaos }));

app.post('/chaos', async (request) => {
  const body = (request.body ?? {}) as { failRate?: number; latencyMs?: number; down?: boolean };
  if (typeof body.failRate === 'number') chaos.failRate = Math.min(1, Math.max(0, body.failRate));
  if (typeof body.latencyMs === 'number') chaos.latencyMs = Math.max(0, body.latencyMs);
  if (typeof body.down === 'boolean') chaos.down = body.down;
  return { instance, chaos };
});

app.get('/slow', async (request) => {
  const query = request.query as { ms?: string };
  const ms = Math.min(30_000, Number(query.ms ?? 1_000));
  await new Promise((resolve) => setTimeout(resolve, ms));
  return { instance, sleptMs: ms };
});

app.get('/whoami', async (request) => {
  await applyChaos();
  return {
    instance,
    userId: request.headers['x-user-id'] ?? null,
    roles: request.headers['x-user-roles'] ?? null,
    requestId: request.headers['x-request-id'] ?? null,
    route: request.headers['x-gateway-route'] ?? null,
  };
});

app.get('/users', async () => {
  calls += 1;
  await applyChaos();
  return { instance, users: [{ id: '1', name: 'Ada' }, { id: '2', name: 'Grace' }] };
});

app.get('/users/:id', async (request) => {
  calls += 1;
  await applyChaos();
  const { id } = request.params as { id: string };
  return {
    id,
    name: id === '1' ? 'Ada' : 'Grace',
    instance,
    userId: request.headers['x-user-id'] ?? null,
  };
});

app.post('/users', async (request, reply) => {
  calls += 1;
  await applyChaos();
  reply.code(201);
  return { instance, created: request.body ?? null };
});

async function applyChaos(): Promise<void> {
  if (chaos.latencyMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, chaos.latencyMs));
  }
  if (chaos.down || Math.random() < chaos.failRate) {
    const error = new Error('chaos failure') as Error & { statusCode?: number };
    error.statusCode = 503;
    throw error;
  }
}

// Serverless functions import this module for its handler; only standalone runs bind a port.
if (process.env.VERCEL === undefined) {
  await app.listen({ port, host: '0.0.0.0' });
}

export { app };
