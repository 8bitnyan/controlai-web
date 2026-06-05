#!/usr/bin/env tsx
/**
 * One-off heal script: fix backward edges + node positions + Device.parentDeviceKey
 * for the siteGroup cmpthcav0000cqo8so2pq6dvf canvas.
 *
 * What this fixes:
 *  1. Edges `source: oneoff-gw-* → target: oneoff-child-*` are reversed to
 *     `source: oneoff-child-* → target: oneoff-gw-*` (sensor → gateway = data flow).
 *  2. oneoff-child-* nodes are repositioned LEFT of their gateway.
 *  3. oneoff-child-* node.data.rs485ParentCanvasNodeId is set to the gateway nodeId.
 *  4. ALL Device.parentDeviceKey rows are recomputed via resolveRs485Owner
 *     (heals corrupted hand-drawn nodes too).
 *
 * Usage: pnpm tsx scripts/oneoff-heal-canvas-ownership.ts [--dry-run]
 *
 * Safe to re-run — idempotent.
 */

import { PrismaClient } from '@controlai-web/db';
import { resolveRs485Owner, type OwnerResolvable, type OwnerResolvableEdge } from '../packages/api/src/lib/rs485-ownership';

const SITE_GROUP_ID = 'cmpthcav0000cqo8so2pq6dvf';
const DRY_RUN = process.argv.includes('--dry-run');

// ── types ─────────────────────────────────────────────────────────────────────

interface StoredNode {
  id: string;
  type?: string;
  position?: { x: number; y: number };
  data?: Record<string, unknown>;
}

interface StoredEdge {
  id: string;
  source: string;
  target: string;
  animated?: boolean;
  [key: string]: unknown;
}

// ── main ──────────────────────────────────────────────────────────────────────

async function main() {
  if (DRY_RUN) console.log('⚠️  DRY RUN — no DB writes will be made.\n');

  const db = new PrismaClient();
  try {
    // 1. Load the latest NodeConfig for the site-group (mirrors app load logic).
    const latestConfig = await db.nodeConfig.findFirst({
      where: { siteId: SITE_GROUP_ID },
      orderBy: { version: 'desc' },
    });
    if (!latestConfig) throw new Error(`No NodeConfig found for siteGroup ${SITE_GROUP_ID}`);
    console.log(`Loaded NodeConfig id=${latestConfig.id} version=${latestConfig.version}`);

    const nodes: StoredNode[] = (latestConfig.nodes as unknown as StoredNode[]) ?? [];
    const edges: StoredEdge[] = (latestConfig.edges as unknown as StoredEdge[]) ?? [];
    console.log(`  nodes: ${nodes.length}, edges: ${edges.length}\n`);

    // ── STEP 1+2+3: Fix oneoff-* edges, positions, rs485ParentCanvasNodeId ──

    // Build a map: gatewayNodeId → child nodes (oneoff pairs only)
    const oneoffGatewayIds = new Set(nodes.filter((n) => n.id.startsWith('oneoff-gw-')).map((n) => n.id));
    const oneoffChildIds = new Set(nodes.filter((n) => n.id.startsWith('oneoff-child-')).map((n) => n.id));

    // Find edges that need reversing: source=gateway, target=child
    const edgesFlipped: Array<{ old: StoredEdge; next: StoredEdge }> = [];
    const alreadyCorrectEdges: StoredEdge[] = [];

    for (const edge of edges) {
      if (oneoffGatewayIds.has(edge.source) && oneoffChildIds.has(edge.target)) {
        // Backwards — needs flipping
        const next: StoredEdge = {
          ...edge,
          id: `${edge.target}-${edge.source}`,
          source: edge.target,
          target: edge.source,
        };
        edgesFlipped.push({ old: edge, next });
      } else if (oneoffChildIds.has(edge.source) && oneoffGatewayIds.has(edge.target)) {
        // Already correct
        alreadyCorrectEdges.push(edge);
      }
    }

    console.log(`Edges to flip (gateway→child → child→gateway): ${edgesFlipped.length}`);
    console.log(`Edges already correct (child→gateway):          ${alreadyCorrectEdges.length}`);
    for (const { old, next } of edgesFlipped) {
      console.log(`  FLIP: ${old.id}`);
      console.log(`        ${old.source} → ${old.target}`);
      console.log(`        → ${next.source} → ${next.target} (id: ${next.id})`);
    }

    // Build corrected edge list (swap out flipped edges)
    const flipOldIds = new Set(edgesFlipped.map((f) => f.old.id));
    const newEdges: StoredEdge[] = [
      ...edges.filter((e) => !flipOldIds.has(e.id)),
      ...edgesFlipped.map((f) => f.next),
    ];

    // After flip, build childNodeId → gatewayNodeId map from corrected edges
    const childToGateway = new Map<string, string>();
    for (const edge of newEdges) {
      if (oneoffChildIds.has(edge.source) && oneoffGatewayIds.has(edge.target)) {
        childToGateway.set(edge.source, edge.target);
      }
    }

    // Reposition children + set rs485ParentCanvasNodeId
    const nodesRepositioned: Array<{ nodeId: string; oldX: number; newX: number; oldY: number; newY: number }> = [];
    const rs485Set: Array<{ nodeId: string; gatewayId: string }> = [];

    // Group children by gateway
    const gatewayToChildren = new Map<string, string[]>();
    for (const [childId, gwId] of childToGateway) {
      if (!gatewayToChildren.has(gwId)) gatewayToChildren.set(gwId, []);
      gatewayToChildren.get(gwId)!.push(childId);
    }

    const updatedNodes = nodes.map((node) => {
      if (!oneoffChildIds.has(node.id)) return node;

      const gwId = childToGateway.get(node.id);
      if (!gwId) return node;

      const gwNode = nodes.find((n) => n.id === gwId);
      if (!gwNode?.position) return node;

      // Siblings for vertical spread
      const siblings = gatewayToChildren.get(gwId) ?? [node.id];
      const idx = siblings.indexOf(node.id);
      const n = siblings.length;

      const targetX = gwNode.position.x - 250;
      const targetY = gwNode.position.y + (idx - (n - 1) / 2) * 80;

      const alreadyLeft = node.position && node.position.x < gwNode.position.x;
      const rs485AlreadySet = node.data?.rs485ParentCanvasNodeId === gwId;

      let updatedNode = { ...node, data: { ...(node.data ?? {}) } };

      if (!alreadyLeft) {
        nodesRepositioned.push({
          nodeId: node.id,
          oldX: node.position?.x ?? 0,
          newX: targetX,
          oldY: node.position?.y ?? 0,
          newY: targetY,
        });
        updatedNode = { ...updatedNode, position: { x: targetX, y: targetY } };
      }

      if (!rs485AlreadySet) {
        rs485Set.push({ nodeId: node.id, gatewayId: gwId });
        updatedNode = {
          ...updatedNode,
          data: { ...updatedNode.data, rs485ParentCanvasNodeId: gwId },
        };
      }

      return updatedNode;
    });

    console.log(`\nNodes repositioned (child moved left of gateway): ${nodesRepositioned.length}`);
    for (const r of nodesRepositioned) {
      console.log(`  ${r.nodeId}: x=${r.oldX} → ${r.newX}, y=${r.oldY} → ${r.newY}`);
    }
    console.log(`rs485ParentCanvasNodeId set: ${rs485Set.length}`);
    for (const r of rs485Set) {
      console.log(`  ${r.nodeId} → gateway ${r.gatewayId}`);
    }

    // ── STEP 4: Persist updated NodeConfig ────────────────────────────────────

    const configChanged =
      edgesFlipped.length > 0 || nodesRepositioned.length > 0 || rs485Set.length > 0;

    if (configChanged) {
      console.log('\nPersisting updated NodeConfig...');
      if (!DRY_RUN) {
        await db.nodeConfig.update({
          where: { id: latestConfig.id },
          data: {
            nodes: updatedNodes as unknown as object[],
            edges: newEdges as unknown as object[],
            updatedAt: new Date(),
          },
        });
        console.log('  ✓ NodeConfig updated.');
      } else {
        console.log('  [dry-run] would update NodeConfig.');
      }
    } else {
      console.log('\nNodeConfig already correct — no changes needed.');
    }

    // ── STEP 5: Recompute ALL Device.parentDeviceKey via resolveRs485Owner ────

    console.log('\n─── Recomputing Device.parentDeviceKey for all devices ──────────────');

    // Load ALL Device rows for this site-group
    const allDevices = await db.device.findMany({
      where: { siteId: SITE_GROUP_ID },
      select: { deviceKey: true, canvasNodeId: true, parentDeviceKey: true },
    });
    console.log(`Devices in site-group: ${allDevices.length}`);

    // Build canvasNodeId → deviceKey lookup
    const canvasNodeToDeviceKey = new Map<string, string>();
    for (const d of allDevices) {
      if (d.canvasNodeId) canvasNodeToDeviceKey.set(d.canvasNodeId, d.deviceKey);
    }

    // Use the UPDATED node/edge arrays for resolution (post-flip edges)
    const ownerResolvableNodes: OwnerResolvable[] = updatedNodes.map((n) => ({
      id: n.id,
      data: {
        deviceTypeId: n.data?.deviceTypeId as string | undefined,
        rs485ParentCanvasNodeId: n.data?.rs485ParentCanvasNodeId as string | undefined,
      },
    }));
    const ownerResolvableEdges: OwnerResolvableEdge[] = newEdges.map((e) => ({
      source: e.source,
      target: e.target,
    }));

    // Compute desired parentDeviceKey for each device
    const ownershipUpdates: Array<{
      deviceKey: string;
      canvasNodeId: string;
      oldParent: string | null;
      newParent: string | null;
    }> = [];

    for (const device of allDevices) {
      if (!device.canvasNodeId) continue;

      const node = ownerResolvableNodes.find((n) => n.id === device.canvasNodeId);
      if (!node) continue;

      const ownerCanvasNodeId = resolveRs485Owner(node, ownerResolvableNodes, ownerResolvableEdges);
      const desiredParentDeviceKey = ownerCanvasNodeId
        ? (canvasNodeToDeviceKey.get(ownerCanvasNodeId) ?? null)
        : null;

      if (desiredParentDeviceKey !== device.parentDeviceKey) {
        ownershipUpdates.push({
          deviceKey: device.deviceKey,
          canvasNodeId: device.canvasNodeId,
          oldParent: device.parentDeviceKey,
          newParent: desiredParentDeviceKey,
        });
      }
    }

    console.log(`\nOwnership rows to update: ${ownershipUpdates.length}`);
    for (const u of ownershipUpdates) {
      console.log(
        `  ${u.deviceKey} (nodeId: ${u.canvasNodeId})`
        + `\n    parentDeviceKey: ${u.oldParent ?? 'null'} → ${u.newParent ?? 'null'}`,
      );
    }

    if (ownershipUpdates.length > 0) {
      if (!DRY_RUN) {
        for (const u of ownershipUpdates) {
          await db.device.update({
            where: { deviceKey: u.deviceKey },
            data: { parentDeviceKey: u.newParent },
          });
        }
        console.log(`\n✓ Updated ${ownershipUpdates.length} Device.parentDeviceKey rows.`);
      } else {
        console.log('\n[dry-run] would update ownership rows.');
      }
    } else {
      console.log('\nAll ownership rows already correct — no changes needed.');
    }

    // ── STEP 6: Verification ──────────────────────────────────────────────────

    if (!DRY_RUN) {
      console.log('\n─── Verification ────────────────────────────────────────────────────');

      const verifyDevices = await db.device.findMany({
        where: { siteId: SITE_GROUP_ID },
        select: {
          deviceKey: true,
          canvasNodeId: true,
          parentDeviceKey: true,
          registrationState: true,
        },
      });

      const gateways = verifyDevices.filter((d) => d.parentDeviceKey === null);
      const sensors = verifyDevices.filter((d) => d.parentDeviceKey !== null);

      console.log(`\nGateways / infra (parentDeviceKey = null): ${gateways.length}`);
      for (const d of gateways) {
        console.log(`  [${d.registrationState}] ${d.deviceKey} (canvasNodeId: ${d.canvasNodeId ?? 'none'})`);
      }

      console.log(`\nSensors / children (parentDeviceKey set): ${sensors.length}`);
      for (const d of sensors) {
        console.log(`  [${d.registrationState}] ${d.deviceKey} → parent ${d.parentDeviceKey}`);
      }

      // Check for oneoff children pointing to their gateway
      const oneoffChildren = verifyDevices.filter(
        (d) => d.canvasNodeId?.startsWith('oneoff-child-'),
      );
      const allOneoffChildrenHaveParent = oneoffChildren.every((d) => d.parentDeviceKey !== null);
      console.log(
        `\noneoff-child-* devices: ${oneoffChildren.length}, all have parentDeviceKey: ${allOneoffChildrenHaveParent ? '✅' : '❌'}`,
      );

      const oneoffGateways = verifyDevices.filter(
        (d) => d.canvasNodeId?.startsWith('oneoff-gw-'),
      );
      const allOneoffGatewaysNoParent = oneoffGateways.every((d) => d.parentDeviceKey === null);
      console.log(
        `oneoff-gw-* devices:    ${oneoffGateways.length}, all have parentDeviceKey=null: ${allOneoffGatewaysNoParent ? '✅' : '❌'}`,
      );
    }

    console.log('\n════════════════════════════════════════');
    console.log(DRY_RUN ? 'DRY RUN complete — no changes applied.' : '🎉 Heal complete! Reload the canvas to see sensors on the left feeding into gateways.');
    console.log('════════════════════════════════════════');
  } finally {
    await db.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
