#!/usr/bin/env tsx
/**
 * One-off script: generate UNREGISTERED canvas nodes for the current
 * incoming (discovered) devices on siteGroup cmpthcav0000cqo8so2pq6dvf.
 *
 * Usage: pnpm tsx scripts/oneoff-generate-incoming-nodes.ts
 *
 * Safe to re-run — idempotent: skips nodes whose canvasNodeId already
 * exists in the Device table for this siteGroup.
 */

import { PrismaClient } from '@controlai-web/db';
import {
  defaultNodeData,
  getDeviceType,
  assertKnownDeviceType,
} from '@controlai-web/shared-types';
import { parsePayloadTopology } from '../packages/api/src/lib/payload-topology';
import { createDeviceInternal } from '../packages/api/src/lib/device-internal';

// ── constants ───────────────────────────────────────────────────────────────

const SITE_GROUP_ID = 'cmpthcav0000cqo8so2pq6dvf';
const USER_ID = 'cmpt8ft580000j4thw97pn2t2';

/**
 * Firmware code → deviceTypeId for main-board (gateway) payloads.
 * The sensor registry only covers child types; gateways need explicit mapping.
 */
const GATEWAY_FIRMWARE_MAP: Record<string, string> = {
  MODULES_MAIN: 'modules-main',
  DAEJAK_MAIN_V1: 'modules-main',
  DAEJAK_MAIN: 'modules-main',
};
const FALLBACK_GATEWAY_TYPE = 'core-generic-main-gateway';

// ── helpers ─────────────────────────────────────────────────────────────────

function resolveGatewayDeviceTypeId(firmwareCode: string | null): string {
  if (firmwareCode && GATEWAY_FIRMWARE_MAP[firmwareCode]) {
    return GATEWAY_FIRMWARE_MAP[firmwareCode];
  }
  return FALLBACK_GATEWAY_TYPE;
}

function buildCanvasNode(
  id: string,
  deviceTypeId: string,
  label: string,
  position: { x: number; y: number },
) {
  const manifest = getDeviceType(deviceTypeId);
  if (!manifest) {
    throw new Error(`No manifest for deviceTypeId: ${deviceTypeId}`);
  }
  const base = defaultNodeData(deviceTypeId);
  return {
    id,
    type: manifest.category,
    position,
    data: {
      ...base,
      deviceTypeId: manifest.id,
      deviceTypeVersion: manifest.currentVersion,
      label,
    },
  };
}

// ── main ────────────────────────────────────────────────────────────────────

async function main() {
  const db = new PrismaClient();

  try {
    // 1. Resolve orgId from SiteGroup → Project → Organization
    const siteGroup = await db.site.findUnique({
      where: { id: SITE_GROUP_ID },
      select: { project: { select: { orgId: true } } },
    });
    if (!siteGroup) throw new Error(`SiteGroup ${SITE_GROUP_ID} not found`);
    const orgId = siteGroup.project.orgId;
    console.log(`orgId: ${orgId}`);

    // Verify the userId is a member of this org
    const membership = await db.organizationMember.findFirst({
      where: { orgId, userId: USER_ID },
    });
    const userId = membership
      ? USER_ID
      : (
          await db.organizationMember.findFirstOrThrow({
            where: { orgId },
            select: { userId: true },
          })
        ).userId;
    console.log(`userId: ${userId}${membership ? '' : ' (fallback member)'}`);

    // 2. Load incoming devices for this site-group (status=NEW, brokers in siteGroup)
    //    Broker.siteId (mapped col: siteGroupId) holds the siteGroup id
    const brokersInGroup = await db.broker.findMany({
      where: { siteId: SITE_GROUP_ID },
      select: { id: true },
    });
    const brokerIds = brokersInGroup.map((b) => b.id);

    const incomingDevices = await db.incomingDevice.findMany({
      where: { status: 'NEW', rootBrokerId: { in: brokerIds } },
      orderBy: { createdAt: 'asc' },
    });
    console.log(`\nIncoming devices (status=NEW): ${incomingDevices.length}`);
    for (const d of incomingDevices) {
      console.log(`  ${d.hwid} — ${JSON.stringify(d.lastPayloadSnippet).slice(0, 80)}...`);
    }

    // 3. Identify main boards vs child-only rows by parsing payloads
    //    Parse all payloads to find which hwids appear as children inside a main board
    const allTopologies: Array<{
      incoming: (typeof incomingDevices)[number];
      topology: ReturnType<typeof parsePayloadTopology>;
    }> = incomingDevices.map((d) => ({
      incoming: d,
      topology: parsePayloadTopology(d.lastPayloadSnippet),
    }));

    // Collect hwids that appear as children of some main board
    const childHexIds = new Set<string>();
    for (const { topology } of allTopologies) {
      if (topology.children.length > 0) {
        for (const child of topology.children) childHexIds.add(child.idHex);
      }
    }

    // Main boards = those with children, OR those whose own idHex is not a child of another board
    // Strategy: a "main board" has children OR is not nested under another main board's children
    // For child-detection: also use the IncomingDevice.hwid directly (some payloads
    // carry a hex string as their id, which parsePayloadTopology cannot convert to idHex;
    // we normalise to uppercase for comparison).
    const mainBoards = allTopologies.filter(({ incoming, topology }) => {
      const ownHex = topology.gateway.idHex ?? incoming.hwid.toUpperCase();
      return !childHexIds.has(ownHex);
    });
    const childOnlyBoards = allTopologies.filter(({ incoming, topology }) => {
      const ownHex = topology.gateway.idHex ?? incoming.hwid.toUpperCase();
      return childHexIds.has(ownHex);
    });

    console.log(`\nMain boards to generate nodes for: ${mainBoards.length}`);
    mainBoards.forEach(({ incoming, topology }) => {
      console.log(
        `  [${incoming.hwid}] gw=${topology.gateway.firmwareTypeCode} children=${topology.children.length}`,
      );
    });
    console.log(`Child-only rows (skipped as top-level nodes): ${childOnlyBoards.length}`);
    childOnlyBoards.forEach(({ incoming }) => {
      console.log(`  [${incoming.hwid}] — already nested under a main board`);
    });

    // 4. Load existing NodeConfig to check idempotency and get current state
    const latestConfig = await db.nodeConfig.findFirst({
      where: { siteId: SITE_GROUP_ID },
      orderBy: { version: 'desc' },
    });

    type StoredNode = {
      id: string;
      type?: string;
      position?: { x: number; y: number };
      data?: Record<string, unknown>;
    };
    type StoredEdge = {
      id: string;
      source?: string;
      target?: string;
      animated?: boolean;
    };

    const existingNodes: StoredNode[] = latestConfig
      ? ((latestConfig.nodes as unknown as StoredNode[]) ?? [])
      : [];
    const existingEdges: StoredEdge[] = latestConfig
      ? ((latestConfig.edges as unknown as StoredEdge[]) ?? [])
      : [];

    // Existing Device rows for idempotency: canvasNodeId → deviceKey
    const existingDevices = await db.device.findMany({
      where: { siteId: SITE_GROUP_ID },
      select: { canvasNodeId: true, deviceKey: true, registrationState: true },
    });
    const existingCanvasNodeIds = new Set(existingDevices.map((d) => d.canvasNodeId));

    console.log(
      `\nExisting canvas nodes in NodeConfig: ${existingNodes.length}`,
    );
    console.log(`Existing Device rows in siteGroup: ${existingDevices.length}`);

    // 5. Build new nodes and edges
    const newNodes: StoredNode[] = [];
    const newEdges: StoredEdge[] = [];

    // Map from mainBoard boardHwId → gatewayCanvasNodeId (for summary)
    const summary: Array<{
      hwid: string;
      gatewayNodeId: string;
      gatewayDeviceTypeId: string;
      children: Array<{ idHex: string; nodeId: string; deviceTypeId: string }>;
      skipped: boolean;
      skipReason?: string;
    }> = [];

    for (let gwIdx = 0; gwIdx < mainBoards.length; gwIdx++) {
      const { incoming, topology } = mainBoards[gwIdx];
      const { gateway, children } = topology;

      const gwDeviceTypeId = resolveGatewayDeviceTypeId(gateway.firmwareTypeCode);

      // Validate the device type exists
      try {
        assertKnownDeviceType(gwDeviceTypeId);
      } catch {
        console.warn(`  ⚠ Skipping ${incoming.hwid} — unknown deviceTypeId: ${gwDeviceTypeId}`);
        summary.push({
          hwid: incoming.hwid,
          gatewayNodeId: '(skipped)',
          gatewayDeviceTypeId: gwDeviceTypeId,
          children: [],
          skipped: true,
          skipReason: `Unknown deviceTypeId: ${gwDeviceTypeId}`,
        });
        continue;
      }

      // Idempotency: check if we already have a node for this board
      // Use a stable id derived from the boardHwId so re-runs are idempotent
      const stableGwNodeId = `oneoff-gw-${incoming.hwid.replace(/[^a-zA-Z0-9]/g, '-')}`;
      if (existingCanvasNodeIds.has(stableGwNodeId)) {
        console.log(`  ↩ Already generated gateway for ${incoming.hwid} — skipping`);
        summary.push({
          hwid: incoming.hwid,
          gatewayNodeId: stableGwNodeId,
          gatewayDeviceTypeId: gwDeviceTypeId,
          children: [],
          skipped: true,
          skipReason: 'Already exists',
        });
        continue;
      }

      const gwLabel = gateway.firmwareTypeCode ?? incoming.hwid;
      const gwPosition = { x: 100 + gwIdx * 500, y: 100 };
      const gwNode = buildCanvasNode(stableGwNodeId, gwDeviceTypeId, gwLabel, gwPosition);
      newNodes.push(gwNode as StoredNode);

      const childResults: Array<{ idHex: string; nodeId: string; deviceTypeId: string }> = [];

      for (let childIdx = 0; childIdx < children.length; childIdx++) {
        const child = children[childIdx];
        const childDeviceTypeId = child.deviceTypeId ?? 'core-generic-sensor';

        try {
          assertKnownDeviceType(childDeviceTypeId);
        } catch {
          console.warn(`  ⚠ Skipping child ${child.idHex} — unknown deviceTypeId: ${childDeviceTypeId}`);
          continue;
        }

        const stableChildNodeId = `oneoff-child-${child.idHex}`;
        if (existingCanvasNodeIds.has(stableChildNodeId)) {
          console.log(`  ↩ Child ${child.idHex} already exists — skipping`);
          continue;
        }

        const childLabel = child.firmwareTypeCode ?? child.idHex.slice(0, 8);
        const childPosition = {
          x: gwPosition.x + 200 + childIdx * 40,
          y: gwPosition.y + 100 + childIdx * 40,
        };
        const childNode = buildCanvasNode(stableChildNodeId, childDeviceTypeId, childLabel, childPosition);
        newNodes.push(childNode as StoredNode);

        const edge: StoredEdge = {
          id: `${stableGwNodeId}-${stableChildNodeId}`,
          source: stableGwNodeId,
          target: stableChildNodeId,
          animated: false,
        };
        newEdges.push(edge);

        childResults.push({ idHex: child.idHex, nodeId: stableChildNodeId, deviceTypeId: childDeviceTypeId });
      }

      summary.push({
        hwid: incoming.hwid,
        gatewayNodeId: stableGwNodeId,
        gatewayDeviceTypeId: gwDeviceTypeId,
        children: childResults,
        skipped: false,
      });
    }

    if (newNodes.length === 0) {
      console.log('\n✅ Nothing to add — all boards already have canvas nodes. Done.');
      return;
    }

    console.log(`\nNodes to add: ${newNodes.length} (${newNodes.filter((n) => newNodes.some((nn) => nn.id === n.id)).length} unique)`);

    // 6. Persist NodeConfig: merge new nodes/edges with existing
    const mergedNodes = [...existingNodes, ...newNodes];
    const mergedEdges = [...existingEdges, ...newEdges];

    let savedConfigId: string;
    if (!latestConfig || latestConfig.isActive) {
      // Create a new version
      const version = latestConfig ? latestConfig.version + 1 : 1;
      const created = await db.nodeConfig.create({
        data: {
          siteId: SITE_GROUP_ID,
          version,
          nodes: mergedNodes as object[],
          edges: mergedEdges as object[],
          isActive: false,
        },
      });
      savedConfigId = created.id;
      console.log(`\nCreated new NodeConfig version ${version} (id: ${created.id})`);
    } else {
      // Update the existing draft
      await db.nodeConfig.update({
        where: { id: latestConfig.id },
        data: {
          nodes: mergedNodes as object[],
          edges: mergedEdges as object[],
          updatedAt: new Date(),
        },
      });
      savedConfigId = latestConfig.id;
      console.log(`\nUpdated existing NodeConfig draft (id: ${latestConfig.id})`);
    }

    // 7. Create Device rows — gateways first so children can resolve parentDeviceKey
    //    Build a lookup: canvasNodeId → deviceKey after creation
    const createdDeviceKeyByNodeId = new Map<string, string>();

    // Helper to find parentDeviceKey from edges
    const findParentDeviceKey = (childNodeId: string): string | null => {
      const edge = newEdges.find((e) => e.target === childNodeId);
      if (!edge?.source) return null;
      return createdDeviceKeyByNodeId.get(edge.source) ?? null;
    };

    // Create gateways first (nodes without an incoming edge in newEdges)
    const gatewayNodes = newNodes.filter((n) => !newEdges.some((e) => e.target === n.id));
    const childNodes = newNodes.filter((n) => newEdges.some((e) => e.target === n.id));

    for (const node of gatewayNodes) {
      const deviceTypeId = (node.data?.deviceTypeId as string) ?? 'core-generic-main-gateway';
      const device = await createDeviceInternal(
        {
          orgId,
          userId,
          siteId: SITE_GROUP_ID,
          canvasNodeId: node.id,
          deviceTypeId,
          parentDeviceKey: null,
          config: {},
          simulationDesired: true,
        },
        db,
      );
      createdDeviceKeyByNodeId.set(node.id, device.deviceKey);
      console.log(`  ✓ Device created: ${device.deviceKey} (${deviceTypeId}) [gateway]`);
    }

    // Now create children
    for (const node of childNodes) {
      const deviceTypeId = (node.data?.deviceTypeId as string) ?? 'core-generic-sensor';
      const parentDeviceKey = findParentDeviceKey(node.id);
      const device = await createDeviceInternal(
        {
          orgId,
          userId,
          siteId: SITE_GROUP_ID,
          canvasNodeId: node.id,
          deviceTypeId,
          parentDeviceKey,
          config: {},
          simulationDesired: true,
        },
        db,
      );
      createdDeviceKeyByNodeId.set(node.id, device.deviceKey);
      console.log(
        `  ✓ Device created: ${device.deviceKey} (${deviceTypeId}) [child of ${parentDeviceKey ?? 'none'}]`,
      );
    }

    // 8. Print summary
    console.log('\n═══════════════════════════════════════');
    console.log('SUMMARY');
    console.log('═══════════════════════════════════════');
    for (const s of summary) {
      if (s.skipped) {
        console.log(`⏭  ${s.hwid} — SKIPPED (${s.skipReason})`);
      } else {
        const gwDevKey = createdDeviceKeyByNodeId.get(s.gatewayNodeId) ?? '(pre-existing)';
        console.log(`✅ ${s.hwid}`);
        console.log(`   Gateway: nodeId=${s.gatewayNodeId}, deviceKey=${gwDevKey}, type=${s.gatewayDeviceTypeId}`);
        for (const c of s.children) {
          const cDevKey = createdDeviceKeyByNodeId.get(c.nodeId) ?? '(pre-existing)';
          console.log(`   Child:   nodeId=${c.nodeId}, deviceKey=${cDevKey}, hex=${c.idHex}, type=${c.deviceTypeId}`);
        }
      }
    }

    // 9. Verification queries
    console.log('\n─── Verification ───────────────────────');
    const stateCounts = await db.device.groupBy({
      by: ['registrationState'],
      _count: { _all: true },
    });
    console.log('Device counts by registrationState:');
    for (const row of stateCounts) {
      console.log(`  ${row.registrationState}: ${row._count._all}`);
    }

    const savedConfig = await db.nodeConfig.findUnique({
      where: { id: savedConfigId },
      select: { nodes: true, version: true },
    });
    const savedNodes = (savedConfig?.nodes as StoredNode[]) ?? [];
    const newNodeIds = new Set(newNodes.map((n) => n.id));
    const foundInConfig = savedNodes.filter((n) => newNodeIds.has(n.id));
    console.log(
      `\nNodeConfig v${savedConfig?.version}: ${savedNodes.length} total nodes, ${foundInConfig.length}/${newNodes.length} new nodes confirmed ✓`,
    );

    console.log('\n🎉 Done! Reload the canvas and double-click any UNREGISTERED node to claim.');
  } finally {
    await db.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
