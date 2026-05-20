import fp from 'fastify-plugin';
import { RequestEventBus } from '../observability/event-bus.js';

export default fp(
  async (app) => {
    app.decorate('eventBus', new RequestEventBus());
  },
  { name: 'events' },
);
