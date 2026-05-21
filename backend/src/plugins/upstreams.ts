import fp from 'fastify-plugin';
import type { GatewayConfig } from '../config/types.js';
import { HealthChecker } from '../upstream/health-checker.js';
import { UpstreamRegistry } from '../upstream/registry.js';
import { RetryBudget } from '../upstream/retry.js';

export default fp(
  async (app, opts: { config: GatewayConfig }) => {
    const registry = new UpstreamRegistry(opts.config.upstreams.values());
    const checker = new HealthChecker(registry, {
      onTransition: (instance, healthy) => {
        app.log.info({ instance: instance.url, healthy }, 'upstream health changed');
      },
    });

    app.decorate('upstreams', registry);
    app.decorate('healthChecker', checker);
    app.decorate('retryBudget', new RetryBudget());

    app.addHook('onReady', async () => {
      await checker.checkAll();
      checker.start();
    });

    app.addHook('onClose', async () => {
      checker.stop();
    });
  },
  { name: 'upstreams' },
);
