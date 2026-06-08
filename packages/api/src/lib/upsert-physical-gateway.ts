/**
 * Ensures a physical Gateway row exists for a registered gateway-category board,
 * mapping clientId = normalized hwid → deviceKey so the external tsdb-writer's
 * topic-translator can persist real-device readings.
 *
 * Must be called inside an existing Prisma transaction immediately after the
 * gateway Device row is marked REGISTERED.  Skips gracefully (no throw) when:
 *   - the device is not a gateway-category type
 *   - the system root broker cannot be found
 *   - the root broker is missing any TLS credential fields
 */
import type { PrismaClient } from '@controlai-web/db';
import { getDeviceType } from '@controlai-web/shared-types';
import { resolveRootBrokerTarget } from './simulator-gateway-identity';

type TxClient = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

interface PhysicalGatewayArgs {
  /** The gateway Device row (must include deviceKey, siteId, canvasNodeId, deviceTypeId). */
  device: {
    deviceKey: string;
    siteId: string;
    canvasNodeId: string;
    deviceTypeId: string;
  };
  /** Raw hwid as reported by the board (will be normalized: trim + toUpperCase). */
  hwid: string;
}

/**
 * Upserts a `kind='physical'` Gateway row for the given board, reusing the
 * system root broker's TLS credentials so the tsdb-writer can resolve
 * `modules/{groupId}/NDATA/{clientId}` → deviceKey.
 *
 * Idempotent: subsequent calls for the same (siteId, canvasNodeId) update
 * the connection fields without duplicating the row or touching runtime-status
 * columns (lastStatus, lastError, lastProvisionedAt, etc.).
 */
export async function upsertPhysicalGatewayForBoard(
  tx: TxClient,
  { device, hwid }: PhysicalGatewayArgs,
): Promise<void> {
  // Only gateway-category boards get a Gateway row.
  const manifest = getDeviceType(device.deviceTypeId);
  if (!manifest || manifest.category !== 'gateway') return;

  const normalizedHwid = hwid.trim().toUpperCase();

  // Cast tx to PrismaClient so we can reuse the broker-chain resolver.
  // The transaction client exposes the same query methods; the cast is safe
  // because resolveRootBrokerTarget only uses broker.findFirst + $queryRaw.
  const prismaLike = tx as unknown as PrismaClient;

  const rootBroker = await tx.broker.findFirst({ where: { isSystemRoot: true } });
  if (!rootBroker) {
    console.warn('[upsertPhysicalGateway] no system root broker found; skipping gateway upsert', {
      deviceKey: device.deviceKey,
    });
    return;
  }
  if (!rootBroker.mqttCa || !rootBroker.mqttCert || !rootBroker.mqttKey) {
    console.warn('[upsertPhysicalGateway] root broker missing TLS credentials; skipping gateway upsert', {
      deviceKey: device.deviceKey,
      rootBrokerId: rootBroker.id,
      hasCa: Boolean(rootBroker.mqttCa),
      hasCert: Boolean(rootBroker.mqttCert),
      hasKey: Boolean(rootBroker.mqttKey),
    });
    return;
  }

  const target = await resolveRootBrokerTarget(prismaLike);
  if (!target) {
    console.warn('[upsertPhysicalGateway] root broker chain unresolvable; skipping gateway upsert', {
      deviceKey: device.deviceKey,
    });
    return;
  }

  const label = 'Physical Gateway';

  await tx.gateway.upsert({
    where: {
      siteId_canvasNodeId: {
        siteId: device.siteId,
        canvasNodeId: device.canvasNodeId,
      },
    },
    create: {
      siteId: device.siteId,
      canvasNodeId: device.canvasNodeId,
      deviceKey: device.deviceKey,
      label,
      kind: 'physical',
      mode: 'cbor-modules-cloud',
      endpointURL: target.endpointURL,
      tlsServername: target.tlsServername,
      groupId: target.controlaiTenantId,
      clientId: normalizedHwid,
      rootCaPemEnc: rootBroker.mqttCa,
      clientCertPemEnc: rootBroker.mqttCert,
      clientKeyPemEnc: rootBroker.mqttKey,
      sensors: [],
      desiredState: 'stopped',
      simulationDesired: false,
    },
    update: {
      deviceKey: device.deviceKey,
      label,
      kind: 'physical',
      mode: 'cbor-modules-cloud',
      endpointURL: target.endpointURL,
      tlsServername: target.tlsServername,
      groupId: target.controlaiTenantId,
      clientId: normalizedHwid,
      rootCaPemEnc: rootBroker.mqttCa,
      clientCertPemEnc: rootBroker.mqttCert,
      clientKeyPemEnc: rootBroker.mqttKey,
      sensors: [],
      simulationDesired: false,
    },
  });
}
