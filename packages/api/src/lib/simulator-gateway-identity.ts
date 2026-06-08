/**
 * Resolves the mTLS identity a simulator Gateway should use to connect to the
 * cloud broker.  Uses the SYSTEM ROOT broker's site (the only trust domain the
 * broker actually trusts) and mints a DISTINCT per-gateway client cert so the
 * simulator never collides with the mqtt-bridge's CN ("mqtt-bridge").
 *
 * Empirically verified: a cert minted under the root site → CONNACK (trusted);
 * a cert minted under a per-canvas site → TLS alert 48 unknown_ca.
 */
import type { PrismaClient, ControlaiInstance } from '@controlai-web/db';
import { resolveBrokerChain } from './resolve-broker-chain';
import { callDaemon } from './daemon-client';
import { encryptToken } from './crypto';

export interface SimulatorGatewayIdentity {
  /** mqtts://<root-instance-host>:8883 */
  endpointURL: string;
  /** SNI hostname the simulator MQTT client must present */
  tlsServername: string;
  /** Daemon tenant id (used as MQTT groupId / topic namespace) */
  groupId: string;
  /** Already-encrypted root CA PEM */
  rootCaPemEnc: string;
  /** Already-encrypted per-gateway client cert PEM */
  clientCertPemEnc: string;
  /** Already-encrypted per-gateway client key PEM */
  clientKeyPemEnc: string;
}

/**
 * The root broker target resolved WITHOUT minting a cert.  Used as a cheap
 * pre-check to decide whether an existing Gateway row is already on the root
 * identity (endpointURL match) or still on a stale per-canvas identity and
 * needs migration.
 */
export interface RootBrokerTarget {
  endpointURL: string;
  tlsServername: string;
  controlaiTenantId: string;
  controlaiSiteId: string;
  /** Already-encrypted root CA PEM */
  mqttCaEnc: string;
}

/**
 * Resolve the system root broker's connection target WITHOUT minting a cert.
 * Returns null if the root broker cannot be found or its chain is incomplete.
 * Callers use this to compare the existing Gateway's endpointURL against the
 * root endpoint before deciding whether to skip re-mint (idempotency) or
 * migrate (overwrite stale per-canvas identity).
 */
export async function resolveRootBrokerTarget(prisma: PrismaClient): Promise<RootBrokerTarget | null> {
  const rootBroker = await prisma.broker.findFirst({ where: { isSystemRoot: true } });
  if (!rootBroker) {
    console.warn('[simulatorGatewayIdentity] no system root broker found; cannot resolve target');
    return null;
  }

  const resolved = await resolveBrokerChain(rootBroker.id, prisma);
  if (
    !resolved ||
    !resolved.endpoint ||
    !resolved.controlaiTenantId ||
    !resolved.controlaiSiteId ||
    !resolved.tlsServername ||
    !resolved.mqttCa
  ) {
    console.warn('[simulatorGatewayIdentity] root broker chain incomplete; cannot resolve target', {
      rootBrokerId: rootBroker.id,
      endpoint: resolved?.endpoint,
      tenantId: resolved?.controlaiTenantId,
      siteId: resolved?.controlaiSiteId,
      hasTlsServername: Boolean(resolved?.tlsServername),
      hasMqttCa: Boolean(resolved?.mqttCa),
    });
    return null;
  }

  return {
    endpointURL: resolved.endpoint,
    tlsServername: resolved.tlsServername,
    controlaiTenantId: resolved.controlaiTenantId,
    controlaiSiteId: resolved.controlaiSiteId,
    mqttCaEnc: resolved.mqttCa,
  };
}

/**
 * Resolve the simulator gateway identity for a canvas gateway node.
 *
 * Steps:
 * 1. Resolve the root broker target (endpoint/tenant/site/SNI/CA).
 * 2. Mint a DISTINCT per-gateway client cert (slug `simgw-<first8ofNodeId>`)
 *    under the root site so the simulator presents a CN different from
 *    `mqtt-bridge` (EMQX peer_cert_as_clientid avoids eviction).
 * 3. Return the assembled identity — or null if any required field is missing
 *    (caller logs and skips gateway creation).
 */
export async function resolveSimulatorGatewayIdentity(args: {
  prisma: PrismaClient;
  instance: Pick<ControlaiInstance, 'baseURL' | 'bearerTokenEnc'>;
  canvasNodeId: string;
}): Promise<SimulatorGatewayIdentity | null> {
  const { prisma, instance, canvasNodeId } = args;

  const target = await resolveRootBrokerTarget(prisma);
  if (!target) return null;

  // Mint a per-gateway cert.  The slug becomes the MQTT clientId via EMQX
  // peer_cert_as_clientid — it MUST differ from "mqtt-bridge" and from other
  // gateway slugs to prevent eviction.
  const rawSlug = 'simgw-' + canvasNodeId.slice(0, 8).toLowerCase().replace(/[^a-z0-9-]/g, '');
  // Guarantee the slug starts with a letter (regex: ^[a-z][a-z0-9-]{0,40}$).
  const slug = /^[a-z]/.test(rawSlug) ? rawSlug : `s${rawSlug}`;

  let mintedCert: { cert_pem?: string; key_pem?: string; ca_pem?: string };
  try {
    mintedCert = await callDaemon<{ cert_pem?: string; key_pem?: string; ca_pem?: string }>(
      instance,
      `/v1/tenants/${target.controlaiTenantId}/sites/${target.controlaiSiteId}/pki/certs`,
      { method: 'POST', body: JSON.stringify({ gateway: slug }) },
    );
  } catch (err) {
    console.warn('[simulatorGatewayIdentity] cert mint failed', { canvasNodeId, slug, error: err });
    return null;
  }

  if (!mintedCert.cert_pem || !mintedCert.key_pem) {
    console.warn('[simulatorGatewayIdentity] cert mint response missing cert_pem or key_pem', {
      canvasNodeId,
      slug,
      hasCert: Boolean(mintedCert.cert_pem),
      hasKey: Boolean(mintedCert.key_pem),
    });
    return null;
  }

  // CA: prefer the freshly-minted ca_pem (raw → encrypt); fall back to the
  // root broker chain's persisted CA (already encrypted).
  const rootCaPemEnc = mintedCert.ca_pem ? encryptToken(mintedCert.ca_pem) : target.mqttCaEnc;

  return {
    endpointURL: target.endpointURL,
    tlsServername: target.tlsServername,
    groupId: target.controlaiTenantId,
    rootCaPemEnc,
    clientCertPemEnc: encryptToken(mintedCert.cert_pem),
    clientKeyPemEnc: encryptToken(mintedCert.key_pem),
  };
}
