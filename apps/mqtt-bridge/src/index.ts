import { serve } from '@hono/node-server';
import { app } from './server';
import { reconcileOnBoot } from './boot-reconcile';

const PORT = Number(process.env.PORT ?? 8080);

serve({ fetch: app.fetch, port: PORT }, (info) => {
  console.log(`[mqtt-bridge] listening on http://localhost:${info.port}`);
  // Open persistent MQTT subscriptions for every provisioned pool root so
  // IncomingDevice rows get written regardless of whether a browser is
  // currently watching the live broker log.
  reconcileOnBoot().catch((err) => {
    console.error('[mqtt-bridge] boot-reconcile failed:', err);
  });
});
