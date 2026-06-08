import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { router, orgProcedure } from '../trpc';
import { callDaemon, DaemonError } from '../lib/daemon-client';
import { resolveInstanceForOrg } from '../lib/resolve-instance-for-org';
import { resolveDaemonRowKey } from '../lib/resolve-daemon-row-key';

/**
 * A single time-series reading row from the daemon TSDB.
 * Either deviceKey or sensorId may be present depending on the daemon version.
 */
export interface Reading {
  deviceKey?: string;
  sensorId?: string;
  value: number;
  ts: string;
}

/** Map a raw daemon row (unknown shape) to a Reading defensively. */
function toReading(raw: unknown): Reading | null {
  if (raw === null || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const value = typeof row.value === 'number' ? row.value : Number(row.value);
  const ts = typeof row.ts === 'string' ? row.ts : String(row.ts ?? '');
  if (!Number.isFinite(value) || !ts) return null;
  return {
    ...(typeof row.deviceKey === 'string' ? { deviceKey: row.deviceKey } : {}),
    ...(typeof row.sensorId === 'string' ? { sensorId: row.sensorId } : {}),
    value,
    ts,
  };
}

const UPSTASH_REDIS_URL = process.env.UPSTASH_REDIS_URL;
const UPSTASH_REDIS_TOKEN = process.env.UPSTASH_REDIS_TOKEN;

/**
 * Minimal Upstash Redis REST client helper.
 * Sends commands as HTTP requests to the Upstash REST API.
 */
async function redisXRange(
  key: string,
  start: string,
  end: string,
  count: number,
): Promise<Array<[string, string[]]>> {
  if (!UPSTASH_REDIS_URL || !UPSTASH_REDIS_TOKEN) {
    return [];
  }

  const url = `${UPSTASH_REDIS_URL}/xrange/${encodeURIComponent(key)}/${encodeURIComponent(start)}/${encodeURIComponent(end)}?count=${count}`;

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${UPSTASH_REDIS_TOKEN}` },
  });

  if (!response.ok) return [];

  const json = (await response.json()) as { result?: Array<[string, string[]]> };
  return json.result ?? [];
}

export const telemetryRouter = router({
  /**
   * Read the last N MQTT messages for a site from Upstash Redis Streams.
   */
  recent: orgProcedure
    .input(
      z.object({
        orgId: z.string().cuid(),
        siteId: z.string().cuid(),
        topic: z.string().default('#'),
        n: z.number().int().min(1).max(200).default(50),
      }),
    )
    .query(async ({ ctx, input }) => {
      // Verify site belongs to org
      const site = await ctx.prisma.site.findFirst({
        where: { id: input.siteId, project: { orgId: ctx.orgId! } },
      });
      if (!site) throw new TRPCError({ code: 'FORBIDDEN' });

      const streamKey = `${input.siteId}:${input.topic}`;
      const entries = await redisXRange(streamKey, '-', '+', input.n);

      const messages = entries.map(([id, fields]) => {
        const fieldMap: Record<string, string> = {};
        for (let i = 0; i < fields.length - 1; i += 2) {
          fieldMap[fields[i]!] = fields[i + 1]!;
        }
        let payload: unknown = fieldMap.payload;
        try {
          payload = JSON.parse(fieldMap.payload ?? '{}');
        } catch {
          // keep as string
        }
        return {
          id,
          timestamp: fieldMap.timestamp ?? new Date().toISOString(),
          topic: input.topic,
          payload,
        };
      });

      // Return newest first
      return { messages: messages.reverse() };
    }),

  /**
   * Fetch historical telemetry from daemon TimescaleDB (range query).
   *
   * Returns a typed discriminator:
   *   { available: true,  rows: Reading[] }            — daemon responded with data (may be empty)
   *   { available: false, reason: 'unprovisioned', rows: [] }  — broker has no controlaiTenantId yet
   *   { available: false, reason: 'endpoint-missing', rows: [] } — daemon 404 (endpoint not deployed)
   *   { available: false, reason: 'error', rows: [] }  — unexpected daemon/network error
   *
   * `rows` is always present so existing consumers (e.g. msg-rate-chart) keep working.
   */
  range: orgProcedure
    .input(
      z.object({
        orgId: z.string().cuid(),
        siteId: z.string().cuid(),
        start: z.string().datetime(),
        end: z.string().datetime(),
        topic: z.string().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const broker = await ctx.prisma.broker.findFirst({
        where: { siteId: input.siteId, site: { project: { orgId: ctx.orgId! } } },
      });
      if (!broker) throw new TRPCError({ code: 'FORBIDDEN' });

      if (!broker.controlaiTenantId) {
        return { available: false, reason: 'unprovisioned' as const, rows: [] as Reading[] };
      }

      const instance = await resolveInstanceForOrg(ctx.orgId!, ctx.prisma);
      if (!instance) {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message:
            'Admin daemon not configured. Set DEFAULT_DAEMON_BASE_URL and DEFAULT_DAEMON_BEARER_TOKEN environment variables and restart the server.',
        });
      }

      try {
        const raw = await callDaemon<unknown[]>(
          instance,
          `/v1/tenants/${broker.controlaiTenantId}/tsdb/query`,
          {
            method: 'POST',
            body: JSON.stringify({
              start: input.start,
              end: input.end,
              topic: input.topic,
            }),
          },
        );
        const rawRows: Reading[] = (raw ?? []).flatMap((r) => {
          const reading = toReading(r);
          return reading ? [reading] : [];
        });

        const devices = await ctx.prisma.device.findMany({
          where: { siteId: input.siteId },
          select: { deviceKey: true, realUuid: true, canvasNodeId: true },
        });
        const byNode = new Map<string, string>();
        const byUuid = new Map<string, string>();
        for (const d of devices) {
          if (d.canvasNodeId && d.deviceKey) byNode.set(d.canvasNodeId, d.deviceKey);
          if (d.realUuid && d.deviceKey) byUuid.set(d.realUuid, d.deviceKey);
        }

        const rows: Reading[] = rawRows.map((r) => {
          const resolution = resolveDaemonRowKey(r.sensorId, r.deviceKey, byNode, byUuid);
          if (!resolution) return r;
          const remapped: Reading = { deviceKey: resolution.deviceKey, value: r.value, ts: r.ts };
          if (resolution.resolvedSensorId !== undefined) remapped.sensorId = resolution.resolvedSensorId;
          return remapped;
        });

        return { available: true as const, rows };
      } catch (err) {
        if (err instanceof DaemonError && err.statusCode === 404) {
          return { available: false, reason: 'endpoint-missing' as const, rows: [] as Reading[] };
        }
        console.error('[telemetry.range] Unexpected daemon error:', err);
        return { available: false, reason: 'error' as const, rows: [] as Reading[] };
      }
    }),
});
