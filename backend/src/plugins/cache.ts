import fp from 'fastify-plugin';
import type { GatewayConfig } from '../config/types.js';
import { RedisCacheStore } from '../cache/store.js';
import { SingleFlight } from '../cache/single-flight.js';

export default fp(
  async (app, opts: { config: GatewayConfig }) => {
    app.decorate('cache', new RedisCacheStore(app.redis, opts.config.redis.keyPrefix));
    app.decorate('singleFlight', new SingleFlight());
  },
  { name: 'cache' },
);
