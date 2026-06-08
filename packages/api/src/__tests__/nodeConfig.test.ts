import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { assertKnownDeviceType, registerDeviceType, __resetRegistryForTests } from '@controlai-web/shared-types';
import { resolveRs485Owner } from '../lib/rs485-ownership';
import type { OwnerResolvable, OwnerResolvableEdge } from '../lib/rs485-ownership';

const legacyNodeTypeToDeviceTypeId = {
  sensor: 'core-generic-sensor',
  gateway: 'core-generic-gateway',
  broker: 'core-generic-broker',
  ingest: 'core-generic-ingest',
  timescaledb: 'core-generic-tsdb',
  monitoring: 'core-generic-monitoring',
} as const;

/**
 * Unit tests for nodeConfig router logic.
 *
 * The router uses Prisma, so we mock the db layer and simulate the router
 * procedures directly to verify:
 *   - save creates a new version when the latest is active or no config exists
 *   - save updates in-place when the latest draft exists
 *   - setActive clears all previous active flags
 *   - load returns null when no config exists for a siteGroup
 */

// ─── Helper: build a minimal mock Prisma for nodeConfig ──────────────────────

function makeNodeConfigPrisma(overrides: {
  siteGroupFindFirst?: unknown;
  nodeConfigFindFirst?: unknown;
  nodeConfigFindMany?: unknown;
  nodeConfigCreate?: unknown;
  nodeConfigUpdate?: unknown;
  nodeConfigUpdateMany?: unknown;
  deviceFindUnique?: unknown;
  deviceFindMany?: unknown;
  deviceCreate?: unknown;
  deviceDelete?: unknown;
  deviceUpdate?: unknown;
} = {}) {
  return {
    siteGroup: {
      findFirst: vi.fn().mockResolvedValue(
        overrides.siteGroupFindFirst !== undefined
          ? overrides.siteGroupFindFirst
          : { id: 'sg-1', project: { orgId: 'org-1' } },
      ),
    },
    nodeConfig: {
      findFirst: vi.fn().mockResolvedValue(overrides.nodeConfigFindFirst ?? null),
      findMany: vi.fn().mockResolvedValue(overrides.nodeConfigFindMany ?? []),
      create: vi.fn().mockResolvedValue(overrides.nodeConfigCreate ?? { id: 'nc-new', version: 1, isActive: false }),
      update: vi.fn().mockResolvedValue(overrides.nodeConfigUpdate ?? { id: 'nc-1', version: 1, isActive: false }),
      updateMany: vi.fn().mockResolvedValue(overrides.nodeConfigUpdateMany ?? { count: 1 }),
    },
    device: {
      findUnique: vi.fn().mockResolvedValue(overrides.deviceFindUnique ?? null),
      findMany: vi.fn().mockResolvedValue(overrides.deviceFindMany ?? []),
      create: vi.fn().mockResolvedValue(overrides.deviceCreate ?? { deviceKey: 'dev-1' }),
      delete: vi.fn().mockResolvedValue(overrides.deviceDelete ?? { deviceKey: 'dev-1' }),
      update: vi.fn().mockResolvedValue(overrides.deviceUpdate ?? { deviceKey: 'dev-1' }),
    },
  };
}

// ─── Simulated router logic (mirroring nodeConfig.ts) ────────────────────────

async function simulateSave(
  prisma: ReturnType<typeof makeNodeConfigPrisma>,
  input: { siteGroupId: string; orgId: string; nodes: unknown[]; edges: unknown[] },
) {
  const sg = await prisma.siteGroup.findFirst({ where: {} });
  if (!sg) throw new TRPCError({ code: 'FORBIDDEN' });

  const latest = await prisma.nodeConfig.findFirst({ where: {} });

  for (const node of input.nodes) {
    const parsedNode = z
      .object({
        data: z.object({ deviceTypeId: z.string().optional() }).optional(),
      })
      .passthrough()
      .parse(node);
    const deviceTypeId = parsedNode.data?.deviceTypeId;
    if (!deviceTypeId) continue;
    try {
      assertKnownDeviceType(deviceTypeId);
    } catch {
      throw new TRPCError({ code: 'BAD_REQUEST', message: `Unknown device-type: ${deviceTypeId}` });
    }
  }

  // Fetch current device rows for all new-config nodes (mirrors router's initial findMany).
  const currentDevices = await prisma.device.findMany({ where: {} });
  type DeviceRow = { deviceKey: string; canvasNodeId: string; parentDeviceKey?: string | null; registrationState?: string; simulationDesired?: boolean };
  const deviceByNodeId = new Map((currentDevices as DeviceRow[]).map((d) => [d.canvasNodeId, d]));

  if (!latest || (latest as { isActive?: boolean }).isActive) {
    const nextVersion = latest ? (latest as { version: number }).version + 1 : 1;
    const persisted = await prisma.nodeConfig.create({
      data: {
        siteGroupId: input.siteGroupId,
        version: nextVersion,
        nodes: input.nodes as unknown[],
        edges: input.edges as unknown[],
        isActive: false,
      },
    });

    const previousNodes = latest ? (((latest as { nodes?: unknown[] }).nodes as unknown[]) ?? []) : [];
    const prevIds = new Set(previousNodes.map((n) => (n as { id: string }).id));
    const newIds = new Set(input.nodes.map((n) => (n as { id: string }).id));
    const added = input.nodes.filter((n) => !prevIds.has((n as { id: string }).id));
    const removed = previousNodes.filter((n) => !newIds.has((n as { id: string }).id));

    const addedIds = new Set(added.map((n) => (n as { id: string }).id));

    for (const node of added) {
      const parsedNode = node as { id: string; data?: { deviceTypeId?: string; config?: unknown } };
      if (!deviceByNodeId.has(parsedNode.id)) {
        await prisma.device.create({
          data: {
            siteGroupId: input.siteGroupId,
            canvasNodeId: parsedNode.id,
            deviceTypeId: parsedNode.data?.deviceTypeId ?? 'core-generic-sensor',
            config: parsedNode.data?.config ?? {},
            simulationDesired: true,
            registrationState: 'UNREGISTERED',
          },
        });
      }
    }

    for (const node of removed) {
      const found = await prisma.device.findUnique({
        where: {
          siteGroupId_canvasNodeId: {
            siteGroupId: input.siteGroupId,
            canvasNodeId: (node as { id: string }).id,
          },
        },
      });
      if (!found) continue;
      const device = found as { deviceKey: string };
      await prisma.device.delete({ where: { deviceKey: device.deviceKey } });
    }

    // Self-heal: existing-config nodes whose device row went missing.
    for (const node of input.nodes) {
      const parsedNode = node as { id: string; data?: { deviceTypeId?: string } };
      if (addedIds.has(parsedNode.id)) continue;
      if (deviceByNodeId.has(parsedNode.id)) continue;
      await prisma.device.create({
        data: {
          siteGroupId: input.siteGroupId,
          canvasNodeId: parsedNode.id,
          deviceTypeId: parsedNode.data?.deviceTypeId ?? 'core-generic-sensor',
          simulationDesired: true,
          registrationState: 'UNREGISTERED',
        },
      });
    }

    return persisted;
  }

  const persisted = await prisma.nodeConfig.update({
    where: { id: (latest as { id: string }).id },
    data: { nodes: input.nodes as unknown[], edges: input.edges as unknown[], updatedAt: new Date() },
  });

  const previousNodes = (((latest as { nodes?: unknown[] }).nodes as unknown[]) ?? []) as Array<{ id: string }>;
  const prevIds = new Set(previousNodes.map((n) => n.id));
  const newIds = new Set(input.nodes.map((n) => (n as { id: string }).id));
  const added = input.nodes.filter((n) => !prevIds.has((n as { id: string }).id));
  const removed = previousNodes.filter((n) => !newIds.has(n.id));

  const addedIds = new Set(added.map((n) => (n as { id: string }).id));

  for (const node of added) {
    const parsedNode = node as { id: string; data?: { deviceTypeId?: string; config?: unknown } };
    if (!deviceByNodeId.has(parsedNode.id)) {
      await prisma.device.create({
        data: {
          siteGroupId: input.siteGroupId,
          canvasNodeId: parsedNode.id,
          deviceTypeId: parsedNode.data?.deviceTypeId ?? 'core-generic-sensor',
          config: parsedNode.data?.config ?? {},
          simulationDesired: true,
          registrationState: 'UNREGISTERED',
        },
      });
    }
  }

  for (const node of removed) {
    const found = await prisma.device.findUnique({
      where: {
        siteGroupId_canvasNodeId: {
          siteGroupId: input.siteGroupId,
          canvasNodeId: node.id,
        },
      },
    });
    if (!found) continue;
    const device = found as { deviceKey: string };
    await prisma.device.delete({ where: { deviceKey: device.deviceKey } });
  }

  // Self-heal: existing-config nodes whose device row went missing.
  for (const node of input.nodes) {
    const parsedNode = node as { id: string; data?: { deviceTypeId?: string } };
    if (addedIds.has(parsedNode.id)) continue;
    if (deviceByNodeId.has(parsedNode.id)) continue;
    await prisma.device.create({
      data: {
        siteGroupId: input.siteGroupId,
        canvasNodeId: parsedNode.id,
        deviceTypeId: parsedNode.data?.deviceTypeId ?? 'core-generic-sensor',
        simulationDesired: true,
        registrationState: 'UNREGISTERED',
      },
    });
  }

  return persisted;
}

async function simulateSetActive(
  prisma: ReturnType<typeof makeNodeConfigPrisma>,
  input: { nodeConfigId: string; orgId: string; appliedHash?: string },
  nc: { id: string; siteGroupId: string; siteGroup: { project: { orgId: string } } },
) {
  if (nc.siteGroup.project.orgId !== input.orgId) {
    throw new TRPCError({ code: 'FORBIDDEN' });
  }

  await prisma.nodeConfig.updateMany({
    where: { siteGroupId: nc.siteGroupId, isActive: true },
    data: { isActive: false },
  });

  return prisma.nodeConfig.update({
    where: { id: input.nodeConfigId },
    data: { isActive: true, appliedAt: new Date(), appliedHash: input.appliedHash ?? null },
  });
}

async function simulateLoad(
  prisma: ReturnType<typeof makeNodeConfigPrisma>,
  _input: { siteGroupId: string; orgId: string },
) {
  const sg = await prisma.siteGroup.findFirst({ where: {} });
  if (!sg) throw new TRPCError({ code: 'FORBIDDEN' });

  // Latest-wins: always fetch highest-version row; isActive is applied-metadata only.
  const target = await prisma.nodeConfig.findFirst({ where: {} });
  if (target) {
    const parsedTarget = z.object({ nodes: z.array(z.unknown()).optional() }).passthrough().parse(target);
    const nodes = (parsedTarget.nodes ?? []).map((node) => {
      const parsedNode = z
        .object({
          type: z.string().optional(),
          data: z.record(z.string(), z.unknown()).optional(),
        })
        .passthrough()
        .parse(node);
      if (parsedNode.data?.deviceTypeId) return node;
      if (!parsedNode.type || !(parsedNode.type in legacyNodeTypeToDeviceTypeId)) return node;
      return {
        ...parsedNode,
        data: {
          ...(parsedNode.data ?? {}),
          deviceTypeId: legacyNodeTypeToDeviceTypeId[parsedNode.type as keyof typeof legacyNodeTypeToDeviceTypeId],
        },
      };
    });
    return { ...target, nodes };
  }
  return null;
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('nodeConfig router', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('load', () => {
    it('returns null when no config exists for the siteGroup', async () => {
      const prisma = makeNodeConfigPrisma({ nodeConfigFindFirst: null });
      const result = await simulateLoad(prisma, { siteGroupId: 'sg-1', orgId: 'org-1' });
      expect(result).toBeNull();
    });

    it('returns the latest version regardless of isActive (latest-wins semantics)', async () => {
      // Even a draft (isActive: false) must be returned — load is not the applied-config selector
      const latestDraft = { id: 'nc-3', version: 3, isActive: false, nodes: [], edges: [] };
      const prisma = makeNodeConfigPrisma({ nodeConfigFindFirst: latestDraft });
      const result = await simulateLoad(prisma, { siteGroupId: 'sg-1', orgId: 'org-1' });
      expect(result).toEqual(latestDraft);
      // findFirst must be called exactly once (no active-first then fallback double-query)
      expect(prisma.nodeConfig.findFirst).toHaveBeenCalledOnce();
      // The where passed to findFirst must NOT filter by isActive
      const callWhere = (vi.mocked(prisma.nodeConfig.findFirst).mock.calls[0]![0] as { where: Record<string, unknown> }).where;
      expect(callWhere).not.toHaveProperty('isActive');
    });

    it('throws FORBIDDEN when siteGroup not found / not in org', async () => {
      const prisma = makeNodeConfigPrisma({ siteGroupFindFirst: null });
      await expect(
        simulateLoad(prisma, { siteGroupId: 'sg-x', orgId: 'org-1' }),
      ).rejects.toThrow(TRPCError);
    });

    it('augments legacy node types with mapped deviceTypeId in memory', async () => {
      const legacyCases = [
        ['sensor', 'core-generic-sensor'],
        ['gateway', 'core-generic-gateway'],
        ['broker', 'core-generic-broker'],
        ['ingest', 'core-generic-ingest'],
        ['timescaledb', 'core-generic-tsdb'],
        ['monitoring', 'core-generic-monitoring'],
      ] as const;

      for (const [legacyType, expectedId] of legacyCases) {
        const activeConfig = {
          id: 'nc-1',
          version: 2,
          isActive: true,
          nodes: [{ id: 'n1', type: legacyType, data: {} }],
          edges: [],
        };
        const prisma = makeNodeConfigPrisma({ nodeConfigFindFirst: activeConfig });
        const result = await simulateLoad(prisma, { siteGroupId: 'sg-1', orgId: 'org-1' });
        expect((result as { nodes: Array<{ data: { deviceTypeId?: string } }> }).nodes[0]?.data.deviceTypeId).toBe(
          expectedId,
        );
        expect(prisma.nodeConfig.update).not.toHaveBeenCalled();
      }
    });

    it('leaves nodes with existing known deviceTypeId untouched', async () => {
      const activeConfig = {
        id: 'nc-1',
        version: 2,
        isActive: true,
        nodes: [{ id: 'n1', type: 'sensor', data: { deviceTypeId: 'core-generic-sensor' } }],
        edges: [],
      };
      const prisma = makeNodeConfigPrisma({ nodeConfigFindFirst: activeConfig });
      const result = await simulateLoad(prisma, { siteGroupId: 'sg-1', orgId: 'org-1' });
      expect((result as { nodes: Array<{ data: { deviceTypeId?: string } }> }).nodes[0]?.data.deviceTypeId).toBe(
        'core-generic-sensor',
      );
    });
  });

  describe('save', () => {
    it('creates a new version (v1) when no config exists', async () => {
      const prisma = makeNodeConfigPrisma({
        nodeConfigFindFirst: null,
        nodeConfigCreate: { id: 'nc-new', version: 1, isActive: false },
      });

      await simulateSave(prisma, {
        siteGroupId: 'sg-1',
        orgId: 'org-1',
        nodes: [],
        edges: [],
      });

      expect(prisma.nodeConfig.create).toHaveBeenCalledOnce();
      const callArg = vi.mocked(prisma.nodeConfig.create).mock.calls[0]![0] as { data: { version: number } };
      expect(callArg.data.version).toBe(1);
    });

    it('increments version when latest config is active', async () => {
      const prisma = makeNodeConfigPrisma({
        nodeConfigFindFirst: { id: 'nc-1', version: 3, isActive: true },
        nodeConfigCreate: { id: 'nc-new', version: 4, isActive: false },
      });

      await simulateSave(prisma, {
        siteGroupId: 'sg-1',
        orgId: 'org-1',
        nodes: [{ id: 'n1' }],
        edges: [],
      });

      expect(prisma.nodeConfig.create).toHaveBeenCalledOnce();
      const callArg = vi.mocked(prisma.nodeConfig.create).mock.calls[0]![0] as { data: { version: number } };
      expect(callArg.data.version).toBe(4); // 3 + 1
    });

    it('updates in-place when the latest config is a draft (not active)', async () => {
      const prisma = makeNodeConfigPrisma({
        nodeConfigFindFirst: { id: 'nc-draft', version: 2, isActive: false },
      });

      await simulateSave(prisma, {
        siteGroupId: 'sg-1',
        orgId: 'org-1',
        nodes: [{ id: 'n1' }],
        edges: [{ id: 'e1' }],
      });

      expect(prisma.nodeConfig.update).toHaveBeenCalledOnce();
      expect(prisma.nodeConfig.create).not.toHaveBeenCalled();
    });

    it('rejects unknown deviceTypeId with BAD_REQUEST and id in message', async () => {
      const prisma = makeNodeConfigPrisma({ nodeConfigFindFirst: null });
      await expect(
        simulateSave(prisma, {
          siteGroupId: 'sg-1',
          orgId: 'org-1',
          nodes: [{ id: 'n1', data: { deviceTypeId: 'unknown-id' } }],
          edges: [],
        }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: expect.stringContaining('unknown-id') });
    });

    it('accepts known deviceTypeId', async () => {
      const prisma = makeNodeConfigPrisma({ nodeConfigFindFirst: null });
      await expect(
        simulateSave(prisma, {
          siteGroupId: 'sg-1',
          orgId: 'org-1',
          nodes: [{ id: 'n1', data: { deviceTypeId: 'core-generic-sensor' } }],
          edges: [],
        }),
      ).resolves.toBeDefined();
      expect(prisma.nodeConfig.create).toHaveBeenCalledOnce();
    });

    it('creates device rows for added nodes', async () => {
      const prisma = makeNodeConfigPrisma({ nodeConfigFindFirst: { id: 'nc-1', version: 1, isActive: false, nodes: [] } });
      await simulateSave(prisma, {
        siteGroupId: 'sg-1',
        orgId: 'org-1',
        nodes: [{ id: 'n1', data: { deviceTypeId: 'core-generic-sensor' } }],
        edges: [],
      });
      expect(prisma.device.create).toHaveBeenCalledOnce();
      const arg = vi.mocked(prisma.device.create).mock.calls[0]![0] as { data: { deviceTypeId: string; canvasNodeId: string } };
      expect(arg.data.deviceTypeId).toBe('core-generic-sensor');
      expect(arg.data.canvasNodeId).toBe('n1');
    });

    it('hard-deletes removed registered devices (releasing any linked board)', async () => {
      const prisma = makeNodeConfigPrisma({
        nodeConfigFindFirst: { id: 'nc-1', version: 1, isActive: false, nodes: [{ id: 'n1' }] },
      });
      vi.mocked(prisma.device.findUnique).mockResolvedValue({ deviceKey: 'dev-1', registrationState: 'REGISTERED' });
      await simulateSave(prisma, { siteGroupId: 'sg-1', orgId: 'org-1', nodes: [], edges: [] });
      expect(prisma.device.delete).toHaveBeenCalledOnce();
      expect(prisma.device.update).not.toHaveBeenCalled();
    });

    it('hard-deletes removed unregistered devices', async () => {
      const prisma = makeNodeConfigPrisma({
        nodeConfigFindFirst: { id: 'nc-1', version: 1, isActive: false, nodes: [{ id: 'n1' }] },
      });
      vi.mocked(prisma.device.findUnique).mockResolvedValue({ deviceKey: 'dev-1', registrationState: 'UNREGISTERED' });
      await simulateSave(prisma, { siteGroupId: 'sg-1', orgId: 'org-1', nodes: [], edges: [] });
      expect(prisma.device.delete).toHaveBeenCalledOnce();
      expect(prisma.device.update).not.toHaveBeenCalled();
    });

    it('does no device mutations when node diff is empty and device row exists', async () => {
      const prisma = makeNodeConfigPrisma({
        nodeConfigFindFirst: { id: 'nc-1', version: 1, isActive: false, nodes: [{ id: 'n1' }] },
        // Provide the existing device row so the heal pass finds it and skips creation.
        deviceFindMany: [{ deviceKey: 'dev-1', canvasNodeId: 'n1', parentDeviceKey: null }],
      });
      await simulateSave(prisma, { siteGroupId: 'sg-1', orgId: 'org-1', nodes: [{ id: 'n1' }], edges: [] });
      expect(prisma.device.create).not.toHaveBeenCalled();
      expect(prisma.device.update).not.toHaveBeenCalled();
      expect(prisma.device.delete).not.toHaveBeenCalled();
    });

    it('self-heals a node present in both configs whose Device row is missing', async () => {
      // n1 is in previous config AND new config, but deviceFindMany returns []
      // (Device row was lost). Save should recreate it.
      const prisma = makeNodeConfigPrisma({
        nodeConfigFindFirst: {
          id: 'nc-1',
          version: 1,
          isActive: false,
          nodes: [{ id: 'n1', data: { deviceTypeId: 'core-generic-sensor' } }],
        },
        deviceFindMany: [], // no existing device rows
      });
      await simulateSave(prisma, {
        siteGroupId: 'sg-1',
        orgId: 'org-1',
        nodes: [{ id: 'n1', data: { deviceTypeId: 'core-generic-sensor' } }],
        edges: [],
      });
      // Device row must be recreated via the heal pass (not the added-diff path,
      // since n1 is present in both prev and new).
      expect(prisma.device.create).toHaveBeenCalledOnce();
      const arg = vi.mocked(prisma.device.create).mock.calls[0]![0] as { data: { canvasNodeId: string; simulationDesired: boolean } };
      expect(arg.data.canvasNodeId).toBe('n1');
      expect(arg.data.simulationDesired).toBe(true);
    });

    it('does NOT overwrite an existing REGISTERED device row on save', async () => {
      // n1 has a REGISTERED device (real board). Save must not call create or update on it.
      const prisma = makeNodeConfigPrisma({
        nodeConfigFindFirst: {
          id: 'nc-1',
          version: 1,
          isActive: false,
          nodes: [{ id: 'n1', data: { deviceTypeId: 'core-generic-sensor' } }],
        },
        deviceFindMany: [
          {
            deviceKey: 'real-board-key',
            canvasNodeId: 'n1',
            parentDeviceKey: null,
            registrationState: 'REGISTERED',
            simulationDesired: false,
          },
        ],
      });
      await simulateSave(prisma, {
        siteGroupId: 'sg-1',
        orgId: 'org-1',
        nodes: [{ id: 'n1', data: { deviceTypeId: 'core-generic-sensor' } }],
        edges: [],
      });
      // The existing REGISTERED row must be untouched.
      expect(prisma.device.create).not.toHaveBeenCalled();
      expect(prisma.device.update).not.toHaveBeenCalled();
    });
  });

  describe('setActive', () => {
    it('clears all previous active flags before setting new one', async () => {
      const prisma = makeNodeConfigPrisma();
      const nc = {
        id: 'nc-2',
        siteGroupId: 'sg-1',
        siteGroup: { project: { orgId: 'org-1' } },
      };

      await simulateSetActive(prisma, { nodeConfigId: 'nc-2', orgId: 'org-1' }, nc);

      // updateMany should have been called to clear old active flags
      expect(prisma.nodeConfig.updateMany).toHaveBeenCalledOnce();
      const updateManyArgs = vi.mocked(prisma.nodeConfig.updateMany).mock.calls[0]![0] as {
        where: { siteGroupId: string; isActive: boolean };
        data: { isActive: boolean };
      };
      expect(updateManyArgs.where.isActive).toBe(true);
      expect(updateManyArgs.data.isActive).toBe(false);
    });

    it('sets isActive=true, appliedAt, and appliedHash on the target config', async () => {
      const prisma = makeNodeConfigPrisma();
      const nc = {
        id: 'nc-2',
        siteGroupId: 'sg-1',
        siteGroup: { project: { orgId: 'org-1' } },
      };

      await simulateSetActive(
        prisma,
        { nodeConfigId: 'nc-2', orgId: 'org-1', appliedHash: 'abc123' },
        nc,
      );

      expect(prisma.nodeConfig.update).toHaveBeenCalledOnce();
      const updateArgs = vi.mocked(prisma.nodeConfig.update).mock.calls[0]![0] as {
        data: { isActive: boolean; appliedHash: string };
      };
      expect(updateArgs.data.isActive).toBe(true);
      expect(updateArgs.data.appliedHash).toBe('abc123');
    });

    it('throws FORBIDDEN when orgId does not match', async () => {
      const prisma = makeNodeConfigPrisma();
      const nc = {
        id: 'nc-2',
        siteGroupId: 'sg-1',
        siteGroup: { project: { orgId: 'org-OTHER' } },
      };

      await expect(
        simulateSetActive(prisma, { nodeConfigId: 'nc-2', orgId: 'org-1' }, nc),
      ).rejects.toThrow(TRPCError);
    });
  });
});

// ─── RS-485 ownership resolution in nodeConfig save ───────────────────────────
//
// These tests verify the hybrid ownership resolver integrates correctly with the
// nodeConfig.save path: resolveRs485Owner is used for all nodes (not just added)
// and reconciles Device.parentDeviceKey without conflating edge direction with
// ownership.

const SENSOR_DT = {
  id: 'test-sensor',
  displayName: 'Test Sensor',
  manufacturer: 'Test',
  model: 'SEN-1',
  category: 'sensor',
  visual: { iconRef: 'thermometer', accentColor: '#10b981' },
  ports: [],
  defaultSignal: { rateMs: 1000, format: 'json', units: 'value', range: { min: 0, max: 100 } },
  constraints: { minIntervalMs: 100 },
};

const GATEWAY_DT = {
  id: 'test-gateway',
  displayName: 'Test Gateway',
  manufacturer: 'Test',
  model: 'GW-1',
  category: 'gateway',
  visual: { iconRef: 'router', accentColor: '#3b82f6' },
  ports: [{ id: 'rs485-1', direction: 'in', portType: 'rs485-bus', maxCount: 16, provides: [], accepts: ['rs485-uplink'] }],
  constraints: { minIntervalMs: 100 },
};

const BROKER_DT = {
  id: 'test-broker',
  displayName: 'Test Broker',
  manufacturer: 'Test',
  model: 'BRK-1',
  category: 'broker',
  visual: { iconRef: 'radio-tower', accentColor: '#f59e0b' },
  ports: [{ id: 'mqtt-1', direction: 'bidir', portType: 'mqtt-topic', maxCount: 1000, provides: ['mqtt-stream'], accepts: ['mqtt-stream'] }],
  constraints: { minIntervalMs: 100 },
};

const INGEST_DT = {
  id: 'test-ingest',
  displayName: 'Test Ingest',
  manufacturer: 'Test',
  model: 'ING-1',
  category: 'ingest',
  visual: { iconRef: 'database', accentColor: '#8b5cf6' },
  ports: [],
  constraints: { minIntervalMs: 100 },
};

/**
 * Compute a map of canvasNodeId → desired parentDeviceKey (or null) using the
 * resolver. This mirrors what nodeConfig.save does after fetching currentDevices.
 *
 * deviceKeyByCanvasNodeId simulates the DB lookup of existing Device rows.
 */
function computeOwnership(
  nodes: OwnerResolvable[],
  edges: OwnerResolvableEdge[],
  deviceKeyByCanvasNodeId: Record<string, string>,
): Record<string, string | null> {
  const result: Record<string, string | null> = {};
  for (const node of nodes) {
    const ownerCanvasNodeId = resolveRs485Owner(node, nodes, edges);
    result[node.id] = ownerCanvasNodeId ? (deviceKeyByCanvasNodeId[ownerCanvasNodeId] ?? null) : null;
  }
  return result;
}

describe('nodeConfig ownership reconciliation via resolveRs485Owner', () => {
  beforeEach(() => {
    __resetRegistryForTests();
    registerDeviceType(SENSOR_DT);
    registerDeviceType(GATEWAY_DT);
    registerDeviceType(BROKER_DT);
    registerDeviceType(INGEST_DT);
  });

  it('sensor→gateway edge: sensor.parent = gateway.deviceKey, gateway.parent = null', () => {
    const nodes: OwnerResolvable[] = [
      { id: 's1', data: { deviceTypeId: 'test-sensor' } },
      { id: 'gw1', data: { deviceTypeId: 'test-gateway' } },
    ];
    const edges: OwnerResolvableEdge[] = [{ source: 's1', target: 'gw1' }];
    const keys = { gw1: 'dk-gw1' };

    const result = computeOwnership(nodes, edges, keys);
    expect(result['s1']).toBe('dk-gw1');
    expect(result['gw1']).toBeNull();
  });

  it('legacy backward gateway→sensor edge: heals to sensor.parent = gateway.deviceKey', () => {
    const nodes: OwnerResolvable[] = [
      { id: 's1', data: { deviceTypeId: 'test-sensor' } },
      { id: 'gw1', data: { deviceTypeId: 'test-gateway' } },
    ];
    // Wrong historical direction (gateway as source): resolver ignores direction
    const edges: OwnerResolvableEdge[] = [{ source: 'gw1', target: 's1' }];
    const keys = { gw1: 'dk-gw1' };

    const result = computeOwnership(nodes, edges, keys);
    expect(result['s1']).toBe('dk-gw1');
    expect(result['gw1']).toBeNull();
  });

  it('broker and ingest nodes always get null parent regardless of edges', () => {
    const nodes: OwnerResolvable[] = [
      { id: 'b1', data: { deviceTypeId: 'test-broker' } },
      { id: 'i1', data: { deviceTypeId: 'test-ingest' } },
    ];
    const edges: OwnerResolvableEdge[] = [{ source: 'b1', target: 'i1' }];
    const keys = { b1: 'dk-b1', i1: 'dk-i1' };

    const result = computeOwnership(nodes, edges, keys);
    expect(result['b1']).toBeNull();
    expect(result['i1']).toBeNull();
  });

  it('re-save after sensor disconnected from gateway: sensor parent cleared to null', () => {
    const nodes: OwnerResolvable[] = [
      { id: 's1', data: { deviceTypeId: 'test-sensor' } },
      { id: 'gw1', data: { deviceTypeId: 'test-gateway' } },
    ];
    // No edge connecting sensor to gateway anymore
    const edges: OwnerResolvableEdge[] = [];
    const keys = { gw1: 'dk-gw1' };

    const result = computeOwnership(nodes, edges, keys);
    expect(result['s1']).toBeNull();
  });

  it('corrupted gateway (wrongly parented under sensor) is healed to null on save', () => {
    // Gateway was previously given a wrong parentDeviceKey pointing to a sensor.
    // After save, resolveRs485Owner(gateway, ...) returns null because gateway is not sensor-like.
    const nodes: OwnerResolvable[] = [
      { id: 's1', data: { deviceTypeId: 'test-sensor' } },
      { id: 'gw1', data: { deviceTypeId: 'test-gateway' } },
    ];
    const edges: OwnerResolvableEdge[] = [{ source: 's1', target: 'gw1' }];
    const keys = { s1: 'dk-s1', gw1: 'dk-gw1' };

    const result = computeOwnership(nodes, edges, keys);
    // Gateway always resolves to null — not parented under sensor
    expect(result['gw1']).toBeNull();
    // Sensor correctly parented under gateway
    expect(result['s1']).toBe('dk-gw1');
  });
});
