import pino from 'pino';
import { prisma } from '@controlai-web/db';
import { reconcileSiteGroup, ensureAllGatewayListeners, startGatewayListenerWatchdog } from './manager.js';

// siteGroup token preserved for wire-compat — see openspec/changes/restructure-site-hierarchy/design.md Decision 6

const logger = pino({ name: 'boot-reconcile' });

/**
 * On startup:
 *   1. Open a passive listener for every Gateway in the DB so real-board
 *      NBIRTH/NDATA/DBIRTH/DDATA flow into the UI regardless of any device's
 *      `simulationDesired` state. This is the key decoupling: simulation is
 *      no longer a prerequisite for capturing real hardware traffic.
 *   2. Then start active publishing for any SiteGroup that has at least one
 *      Device with `simulationDesired: true` (which promotes the listener to
 *      a publisher inside reconcileSiteGroup → startGateway).
 */
export async function reconcileOnBoot(): Promise<void> {
  // (1) Always-on listeners. Failures per-gateway are non-fatal.
  try {
    await ensureAllGatewayListeners();
    logger.info('Gateway listeners established');
  } catch (err) {
    logger.error({ err }, 'Failed to establish gateway listeners');
  }

  // (1b) Watchdog — auto-attach listeners when new Gateway rows appear (e.g.
  // canvas-apply just materialized one) without needing a sim restart.
  startGatewayListenerWatchdog(Number(process.env.SIM_LISTENER_WATCHDOG_MS ?? '10000'));

  // (2) Active publishing only where requested.
  const groups = await prisma.device.groupBy({
    where: { simulationDesired: true },
    by: ['siteId'],
  });

  const siteGroupIds = groups.map((group) => group.siteId);

  if (siteGroupIds.length === 0) {
    logger.info('No site groups to start publishing on boot (listeners still active)');
    return;
  }

  // reconcileSiteGroup now reads the latest NodeConfig for each site group to
  // resolve gateway↔sensor membership from the canvas graph rather than from
  // Device.parentDeviceKey — see openspec/changes/fix-simulator-gateway-graph-resolution.
  logger.info({ count: siteGroupIds.length }, 'Starting publisher reconcile per site group');

  for (const siteGroupId of siteGroupIds) {
    try {
      await reconcileSiteGroup(siteGroupId);
      logger.info({ siteGroupId }, 'SiteGroup reconciled');
    } catch (err) {
      logger.error({ siteGroupId, err }, 'Failed to reconcile site group on boot');
    }
  }
}
