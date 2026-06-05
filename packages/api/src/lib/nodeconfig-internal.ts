import type { Prisma } from '@controlai-web/db';

type NodeShape = {
  id: string;
  type: string;
  position: { x: number; y: number };
  data: Prisma.InputJsonObject;
  parentCanvasNodeId?: string;
};

type EdgeShape = { id: string; source: string; target: string };

export async function appendNodeToNodeConfig(
  tx: Prisma.TransactionClient,
  siteId: string,
  nodeShape: NodeShape,
): Promise<void> {
  const active = await tx.nodeConfig.findFirst({
    where: { siteId, isActive: true },
    orderBy: { version: 'desc' },
  });
  if (!active) return;

  const nodes: unknown[] = Array.isArray(active.nodes) ? [...active.nodes] : [];
  const edges: unknown[] = Array.isArray(active.edges) ? [...active.edges] : [];
  // Embed explicit RS-485 ownership in node data so the resolver can use it
  // even before a save-triggered reconcile runs.
  const nodeData = nodeShape.parentCanvasNodeId
    ? { ...nodeShape.data, rs485ParentCanvasNodeId: nodeShape.parentCanvasNodeId }
    : nodeShape.data;

  nodes.push({
    id: nodeShape.id,
    type: nodeShape.type,
    position: nodeShape.position,
    data: nodeData,
  });
  if (nodeShape.parentCanvasNodeId) {
    // Data-flow direction: sensor (child) is the source, gateway (parent) is the target.
    // Ownership (parentCanvasNodeId / parentDeviceKey) is tracked separately in node data
    // and Device.parentDeviceKey — NOT derived from edge direction.
    edges.push({
      id: `e-${nodeShape.id}-${nodeShape.parentCanvasNodeId}`,
      source: nodeShape.id,
      target: nodeShape.parentCanvasNodeId,
    } as EdgeShape);
  }

  await tx.nodeConfig.update({
    where: { id: active.id },
    data: { nodes: nodes as Prisma.InputJsonValue, edges: edges as Prisma.InputJsonValue, updatedAt: new Date() },
  });
}
