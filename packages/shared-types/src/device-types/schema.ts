import { z } from 'zod';
import { PortType } from './port-types';

export const Category = z.enum(['sensor', 'gateway', 'broker', 'ingest', 'tsdb', 'monitoring']);
const PortTagSchema = z.string().regex(/^[a-z][a-z0-9-]*$/);

export const DevicePortSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  labelI18n: z.record(z.string()).optional(),
  direction: z.enum(['in', 'out', 'bidir']),
  portType: PortType,
  maxCount: z.number().int().positive(),
  provides: z.array(PortTagSchema).default([]),
  accepts: z.array(PortTagSchema).default([]),
  /**
   * Physical multiplicity: how many identical handles to render on the node.
   * Example: a daejak board with 8 RS485 connectors → set count=8. Editor surfaces ONE row,
   * canvas expands to 8 handles with ids `${id}-1`..`${id}-N`.
   * Default 1 (single handle, id stays as-is for backward compat).
   */
  count: z.number().int().min(1).max(64).optional(),
  /**
   * Bundled cable: how many adjacent ports a single connection consumes on each end.
   * Example: a ribbon cable that uses 4 RS485 lines simultaneously → bundleSize=4.
   * Edge metadata records the range; visual edge is rendered thicker. Default 1 (single-port edges).
   */
  bundleSize: z.number().int().min(1).max(16).optional(),
});

export const DefaultSignalSchema = z.object({
  rateMs: z.number().int().min(1),
  format: z.enum(['json', 'cbor', 'binary']),
  units: z.string(),
  range: z.object({ min: z.number(), max: z.number() }),
});

export const DeviceTypeSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9-]*$/),
    displayName: z.string().min(1),
    displayNameI18n: z.record(z.string()).optional(),
    manufacturer: z.string().min(1),
    model: z.string().min(1),
    category: Category,
    firmwareTypeIds: z.array(z.string()).default([]),
    ports: z.array(DevicePortSchema).default([]),
    defaultSignal: DefaultSignalSchema.optional(),
    datasheet: z
      .object({
        firmwareVersion: z.string().optional(),
        datasheetUrl: z.string().url().optional(),
        certifications: z.array(z.string()).default([]),
      })
      .default({}),
    visual: z.object({
      iconRef: z.string().min(1),
      accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      badge: z.string().optional(),
      componentRef: z.string().optional(),
    }),
    registrationHints: z
      .object({
        autoMatchSignature: z.string().optional(),
        expectedChildCount: z.number().int().nonnegative().optional(),
        expectedChildTypeIds: z.array(z.string()).default([]),
      })
      .default({}),
    constraints: z
      .object({
        maxSimulatedRateMs: z.number().int().min(100).optional(),
        minIntervalMs: z.number().int().min(1).default(100),
        maxPayloadBytes: z.number().int().positive().optional(),
      })
      .default({}),
  })
  .strict()
  .superRefine((m, ctx) => {
    const seen = new Set<string>();
    for (const port of m.ports) {
      if (seen.has(port.id)) {
        ctx.addIssue({ code: 'custom', path: ['ports'], message: `duplicate port id: ${port.id}` });
      }
      seen.add(port.id);
      const pCount = port.count ?? 1;
      const pBundle = port.bundleSize ?? 1;
      if (pBundle > pCount) {
        ctx.addIssue({ code: 'custom', path: ['ports'], message: `port ${port.id}: bundleSize (${pBundle}) cannot exceed count (${pCount})` });
      }
    }

    if (m.defaultSignal && m.defaultSignal.rateMs < m.constraints.minIntervalMs) {
      ctx.addIssue({
        code: 'custom',
        path: ['defaultSignal', 'rateMs'],
        message: 'defaultSignal.rateMs must be >= constraints.minIntervalMs',
      });
    }

    if (m.category === 'sensor') {
      if (!m.defaultSignal) ctx.addIssue({ code: 'custom', path: ['defaultSignal'], message: 'sensor requires defaultSignal' });
    }

    if (m.category === 'broker') {
      const mqttProvides = m.ports.filter((p) => p.provides.includes('mqtt-stream'));
      if (mqttProvides.length < 1) {
        ctx.addIssue({ code: 'custom', path: ['ports'], message: 'broker requires at least one port that provides mqtt-stream' });
      }
      if (m.defaultSignal) ctx.addIssue({ code: 'custom', path: ['defaultSignal'], message: 'broker forbids defaultSignal' });
    }

    if (m.category === 'gateway') {
      const hasRequiredPort = m.ports.some((p) => p.portType === 'rs485-bus' || p.portType === 'mqtt-topic');
      if (!hasRequiredPort) {
        ctx.addIssue({ code: 'custom', path: ['ports'], message: 'gateway requires at least one rs485-bus or mqtt-topic port' });
      }
    }

    if (m.category === 'ingest' || m.category === 'tsdb' || m.category === 'monitoring') {
      if (m.defaultSignal) ctx.addIssue({ code: 'custom', path: ['defaultSignal'], message: `${m.category} forbids defaultSignal` });
    }
  });

export type DeviceType = z.infer<typeof DeviceTypeSchema>;
