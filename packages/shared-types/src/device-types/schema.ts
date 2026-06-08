import { z } from 'zod';
import { PortType } from './port-types';

export const Category = z.enum(['sensor', 'gateway', 'broker', 'ingest', 'tsdb', 'monitoring']);
const PortTagSchema = z.string().regex(/^[a-z][a-z0-9-]*$/);

export const DevicePortSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  labelI18n: z.record(z.string()).optional(),
  direction: z.enum(['in', 'out', 'bidir']),
  // Uniform hardware: all links are effectively RS485/uniform-format, so portType
  // is no longer surfaced in the builder. Kept in the schema (default rs485-bus)
  // for backward-compat with existing manifests and node rendering.
  portType: PortType.default('rs485-bus'),
  maxCount: z.number().int().positive(),
  provides: z.array(PortTagSchema).default([]),
  accepts: z.array(PortTagSchema).default([]),
  /**
   * Physical multiplicity: how many identical handles to render on the node.
   * Example: a modules board with 8 RS485 connectors → set count=8. Editor surfaces ONE row,
   * canvas expands to 8 handles with ids `${id}-1`..`${id}-N`.
   * Default 1 (single handle, id stays as-is for backward compat).
   */
  count: z.number().int().min(1).max(64).optional(),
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

    // Connection legality is governed by category adjacency (see category-adjacency.ts),
    // not by per-port protocol/tag matching, so broker/gateway no longer require
    // specific portType or provides tags. Category-level signal rules still apply.
    if (m.category === 'broker') {
      if (m.defaultSignal) ctx.addIssue({ code: 'custom', path: ['defaultSignal'], message: 'broker forbids defaultSignal' });
    }

    if (m.category === 'ingest' || m.category === 'tsdb' || m.category === 'monitoring') {
      if (m.defaultSignal) ctx.addIssue({ code: 'custom', path: ['defaultSignal'], message: `${m.category} forbids defaultSignal` });
    }
  });

export type DeviceType = z.infer<typeof DeviceTypeSchema>;
