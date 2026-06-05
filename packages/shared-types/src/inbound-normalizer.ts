import type { SiteGroupInboundEvent } from './telemetry';

/**
 * Convert a CBOR-decoded id field (Uint8Array / number[] / Buffer-like) into
 * the 24-char uppercase hex string used as `Device.realUuid`.
 * Returns null if the value isn't a 12-byte binary container.
 * Avoids Node `Buffer` type so this stays safe for browser bundles.
 */
function idBufferToHex(id: unknown): string | null {
  let bytes: number[] | null = null;
  if (id instanceof Uint8Array) {
    bytes = Array.from(id);
  } else if (
    Array.isArray(id) &&
    id.every((n) => typeof n === 'number' && n >= 0 && n <= 255)
  ) {
    bytes = id as number[];
  } else if (
    id &&
    typeof id === 'object' &&
    (id as { type?: string }).type === 'Buffer' &&
    Array.isArray((id as { data?: unknown[] }).data)
  ) {
    bytes = (id as { data: number[] }).data;
  }
  if (!bytes || bytes.length !== 12) return null;
  return bytes
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

/**
 * Flatten finite-number entries under `decoded.info` into `<hwid>:<channel>`
 * reading rows (DAEJAK D-channel firmware shape).
 */
function extractInfoChannelReadings(
  decoded: Record<string, unknown>,
  ts: number,
): Array<{ sensorId: string; value: number; ts: number }> {
  const info = decoded.info as Record<string, unknown> | undefined;
  if (!info || typeof info !== 'object') return [];
  const hwid = idBufferToHex(decoded.id);
  if (!hwid) return [];
  const out: Array<{ sensorId: string; value: number; ts: number }> = [];
  for (const [key, raw] of Object.entries(info)) {
    if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;
    out.push({ sensorId: `${hwid}:${key}`, value: raw, ts });
  }
  return out;
}

/**
 * Normalize an already-decoded CBOR object into a `SiteGroupInboundEvent`.
 *
 * Operates on the **post-decode** value — the caller is responsible for
 * CBOR-decoding (both the simulator and mqtt-bridge already do so). This
 * keeps cbor-x out of shared-types and the browser bundle.
 *
 * Returns `null` if the topic is not a recognized `modules/...` path.
 */
export function normalizeDecodedInbound(
  decoded: Record<string, unknown> | undefined,
  params: { topic: string; siteGroupId: string; ts?: number },
): SiteGroupInboundEvent | null {
  const parts = params.topic.split('/');
  if (parts.length < 4 || parts[0] !== 'modules') return null;
  const msgType = parts[2] ?? '';
  const clientId = parts[3] ?? '';
  if (!msgType || !clientId) return null;

  const ts = params.ts ?? Date.now();

  // 'sim' = simulator publishes (type:'MAIN'); 'board' = real firmware
  let source: 'sim' | 'board' = 'board';
  let readings: Array<{ sensorId: string; value: number; ts: number }> | undefined;
  let payloadSummary = msgType;
  let children: Array<Record<string, unknown>> | undefined;

  try {
    if (decoded) {
      const payloadType =
        typeof decoded.type === 'string' ? (decoded.type as string) : '';
      source = payloadType === 'MAIN' ? 'sim' : 'board';

      // ── Children enumeration ─────────────────────────────────────────────
      const infoDevices =
        decoded.info &&
        typeof decoded.info === 'object' &&
        Array.isArray((decoded.info as Record<string, unknown>).devices)
          ? ((decoded.info as Record<string, unknown>).devices as unknown[])
          : null;
      const topLevelChildren =
        (Array.isArray(decoded.children) && decoded.children) ||
        (Array.isArray(decoded.devices) && decoded.devices) ||
        (Array.isArray(decoded.modules) && decoded.modules) ||
        null;
      const rawChildren = infoDevices ?? topLevelChildren;
      if (rawChildren) {
        children = rawChildren.map((c): Record<string, unknown> => {
          const obj: Record<string, unknown> =
            c && typeof c === 'object'
              ? (c as Record<string, unknown>)
              : { value: c };
          const hwid = idBufferToHex((obj as { id?: unknown }).id);
          return hwid ? { ...obj, idHex: hwid } : obj;
        });
      }

      // ── Readings extraction ──────────────────────────────────────────────
      const rawReadings = Array.isArray(decoded.readings) ? decoded.readings : [];
      if (rawReadings.length > 0) {
        readings = rawReadings
          .map((item) => {
            const row = item as Record<string, unknown>;
            const sensorId =
              typeof row.sensorId === 'string' ? row.sensorId : null;
            const value =
              typeof row.value === 'number' ? row.value : null;
            const readingTs =
              typeof row.ts === 'number' ? row.ts : ts;
            return sensorId && value !== null
              ? { sensorId, value, ts: readingTs }
              : null;
          })
          .filter(
            (v): v is { sensorId: string; value: number; ts: number } =>
              v !== null,
          );
      } else if ((msgType === 'DDATA' || msgType === 'DBIRTH') && decoded) {
        readings = extractInfoChannelReadings(decoded, ts);
      }

      // ── Summary line ─────────────────────────────────────────────────────
      if (msgType === 'NDATA') {
        const head = (readings ?? [])
          .slice(0, 4)
          .map((r) => `${r.sensorId}=${r.value.toFixed(3)}`)
          .join(', ');
        const childTag = children?.length ? ` +${children.length} children` : '';
        payloadSummary =
          `NDATA ${readings?.length ?? 0} readings${head ? `: ${head}` : ''}${childTag}`.slice(
            0,
            240,
          );
      } else if (msgType === 'NBIRTH') {
        payloadSummary = `NBIRTH ${rawReadings.length} sensors${children?.length ? ` +${children.length} children` : ''}`;
      } else if (msgType === 'NDEATH') {
        payloadSummary = 'NDEATH';
      } else if (msgType === 'DBIRTH' || msgType === 'DDATA') {
        const hwid = idBufferToHex(decoded.id);
        const head = (readings ?? [])
          .slice(0, 4)
          .map((r) => `${r.sensorId.split(':')[1]}=${r.value.toFixed(3)}`)
          .join(', ');
        payloadSummary =
          `${msgType} ${hwid ?? '?'} ${readings?.length ?? 0}ch${head ? `: ${head}` : ''}`.slice(
            0,
            240,
          );
      }
    }
  } catch {
    payloadSummary = `${msgType} (decode failed)`;
  }

  return {
    siteGroupId: params.siteGroupId,
    topic: params.topic,
    msgType,
    clientId,
    ts,
    payloadSummary,
    readings,
    children,
    decoded,
    source,
  };
}
