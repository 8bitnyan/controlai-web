import { prisma } from '@controlai-web/db';
import { getBrokerConfig } from './broker-registry';
import { ensureSiteClient } from './mqtt-manager';

/**
 * On bridge startup, open a persistent MQTT subscription to every pool root
 * Broker that has TLS credentials provisioned.
 *
 * Why this exists: the bridge's `ensureSiteClient` path was originally
 * triggered lazily by a browser opening an SSE on `/sites/:siteId/stream`
 * (see `useSiteStream` — a hook that the current frontend no longer imports;
 * the devices page now hits the simulator's `/sitegroups/:id/inbound`
 * instead). Without an SSE trigger, the bridge never subscribed to MQTT and
 * `IncomingDevice` was never written → the "discovered devices" UI was
 * always empty.
 *
 * Boot-reconcile decouples the IncomingDevice writer from the SSE consumer:
 * the bridge subscribes on its own, holds the connection open, and writes
 * IncomingDevice rows whenever a board publishes a known-good payload.
 *
 * Failures per broker are non-fatal — a missing cert / bad endpoint on one
 * pool must not prevent the others from coming up.
 */
export async function reconcileOnBoot(): Promise<void> {
  // Pool roots = top of every broker chain. `getBrokerConfig` filters out
  // those without certs (returns null), so we don't need to pre-filter here.
  const poolRoots = await prisma.broker.findMany({
    where: { parentBrokerId: null },
    select: { id: true, name: true, isSystemRoot: true },
  });

  if (poolRoots.length === 0) {
    console.log('[mqtt-bridge] boot-reconcile: no pool root brokers found');
    return;
  }

  console.log(
    `[mqtt-bridge] boot-reconcile: opening subscriptions for ${poolRoots.length} pool root(s)`,
  );

  for (const broker of poolRoots) {
    try {
      const config = await getBrokerConfig(broker.id);
      if (!config) {
        console.log(
          `[mqtt-bridge] boot-reconcile: pool ${broker.id} (${broker.name}) has no cert/endpoint — skipping`,
        );
        continue;
      }
      await ensureSiteClient(broker.id, config);
      console.log(
        `[mqtt-bridge] boot-reconcile: subscribed to pool ${broker.id} (${broker.name}${broker.isSystemRoot ? ', systemRoot' : ''})`,
      );
    } catch (err) {
      console.warn(
        `[mqtt-bridge] boot-reconcile: pool ${broker.id} subscribe failed:`,
        err instanceof Error ? err.message : String(err),
      );
    }
  }
}
