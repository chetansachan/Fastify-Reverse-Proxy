import Fastify from 'fastify';

const app = Fastify({ logger: true });
const instance = process.env.INSTANCE_NAME ?? 'orders-1';
const port = Number(process.env.PORT ?? 3010);

const orders = new Map<string, { id: string; userId: string; total: number }>();

app.get('/health', async () => ({ status: 'ok', instance }));

app.get('/whoami', async (request) => ({
  instance,
  userId: request.headers['x-user-id'] ?? null,
  roles: request.headers['x-user-roles'] ?? null,
  requestId: request.headers['x-request-id'] ?? null,
}));

app.get('/orders/:id', async (request) => {
  const { id } = request.params as { id: string };
  return (
    orders.get(id) ?? {
      id,
      userId: (request.headers['x-user-id'] as string | undefined) ?? null,
      total: 42,
      instance,
    }
  );
});

app.post('/orders', async (request, reply) => {
  const body = (request.body ?? {}) as { total?: number };
  const id = `o_${orders.size + 1}`;
  const order = {
    id,
    userId: (request.headers['x-user-id'] as string | undefined) ?? 'anonymous',
    total: body.total ?? 0,
  };
  orders.set(id, order);
  reply.code(201);
  return { ...order, instance };
});

// Serverless functions import this module for its handler; only standalone runs bind a port.
if (process.env.VERCEL === undefined) {
  await app.listen({ port, host: '0.0.0.0' });
}

export { app };
