import { isSensorlikeDeviceType, isInfraDeviceType, getDeviceType } from '@controlai-web/shared-types';

/**
 * Minimal node shape required for RS-485 ownership resolution.
 * Compatible with the JSON stored in NodeConfig.nodes (open-ended canvas nodes).
 */
export interface OwnerResolvable {
  id: string;
  data?: {
    deviceTypeId?: string;
    /** Explicit RS-485 owner: canvasNodeId of the gateway that owns this sensor. */
    rs485ParentCanvasNodeId?: string;
  };
}

export interface OwnerResolvableEdge {
  source: string;
  target: string;
}

/**
 * Resolves the RS-485 ownership of a canvas node: returns the canvasNodeId of
 * the gateway that physically owns the sensor on the RS-485 bus, or null for
 * gateways, infra nodes, and sensors with ambiguous / missing wiring.
 *
 * Rules (in priority order):
 *  1. Non-sensor-like nodes (gateways + infra) → always null.
 *  2. Explicit `data.rs485ParentCanvasNodeId` pointing to a gateway → use it.
 *  3. Scan ALL edges touching this node (ignoring direction — data-flow direction
 *     is intentionally decoupled from ownership). Find neighbor nodes whose
 *     device-type category is 'gateway'. If exactly one → use it. Otherwise null.
 *
 * Direction-agnostic edge scan means correct sensor→gateway data-flow edges AND
 * legacy incorrect gateway→sensor edges both resolve to the same owner.
 *
 * This function is pure (no DB access) so it can be used in tests and heal scripts.
 */
export function resolveRs485Owner(
  node: OwnerResolvable,
  allNodes: OwnerResolvable[],
  allEdges: OwnerResolvableEdge[],
): string | null {
  const deviceTypeId = node.data?.deviceTypeId;

  // Gateways and infra nodes own nothing — they ARE the top-level or pipeline nodes.
  if (!isSensorlikeDeviceType(deviceTypeId)) return null;

  // Rule 2: explicit override wins if it points to a gateway node.
  const explicitParentId = node.data?.rs485ParentCanvasNodeId;
  if (explicitParentId) {
    const explicitParent = allNodes.find((n) => n.id === explicitParentId);
    if (explicitParent && isGatewayNode(explicitParent)) {
      return explicitParentId;
    }
  }

  // Rule 3: scan all edges touching this node (direction-agnostic).
  const neighborIds = new Set<string>();
  for (const edge of allEdges) {
    if (edge.source === node.id) neighborIds.add(edge.target);
    if (edge.target === node.id) neighborIds.add(edge.source);
  }

  const gatewayNeighbors = [...neighborIds].filter((id) => {
    const neighbor = allNodes.find((n) => n.id === id);
    return neighbor && isGatewayNode(neighbor);
  });

  return gatewayNeighbors.length === 1 ? (gatewayNeighbors[0] ?? null) : null;
}

function isGatewayNode(node: OwnerResolvable): boolean {
  const typeId = node.data?.deviceTypeId;
  if (!typeId) return false;
  if (isInfraDeviceType(typeId)) return false;
  const manifest = getDeviceType(typeId);
  return manifest?.category === 'gateway';
}
