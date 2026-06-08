import { Hono } from 'hono';
import { verifyJWT } from './jwt';
import { getBrokerConfig } from './broker-registry';
import { ensureSiteClient, onSseClientDisconnected } from './mqtt-manager';
import { sseFanout, type SseMessageHandler } from './sse-fanout';
import { readMessagesAfter } from './redis-writer';
import { getRecent } from './last-value-cache';
import { getHealthStatus } from './health';
import { getPoolId } from '@controlai-web/api';
import { prisma } from '@controlai-web/db';

const STREAM_JWT_SECRET = process.env.STREAM_JWT_SECRET;

export const app = new Hono();

// ─── Health check ──────────────────────────────────────────────────────────────

app.get('/health', (c) => {
  return c.json(getHealthStatus());
});

// ─── SSE stream endpoint ───────────────────────────────────────────────────────

app.get('/sites/:siteId/stream', async (c) => {
  const siteId = c.req.param('siteId');
  const token = c.req.query('token');

  // Auth
  if (!token) {
    return c.text('Unauthorized', 401);
  }

  if (!STREAM_JWT_SECRET) {
    return c.text('Server misconfiguration', 500);
  }

  let claims: { siteId: string; userId: string };
  try {
    claims = await verifyJWT(token, STREAM_JWT_SECRET);
  } catch {
    return c.text('Unauthorized', 401);
  }

  // siteId mismatch
  if (claims.siteId !== siteId) {
    return c.text('Forbidden', 403);
  }

  // Resolve all pool-root broker ids for this SiteGroup.
  // The :siteId param is always a SiteGroup id (Prisma model Site); Broker.siteId
  // is the FK to SiteGroup (mapped column: siteGroupId).
  const brokers = await prisma.broker.findMany({
    where: { siteId },
    select: { id: true },
  });

  const poolIdSet = new Set<string>();
  for (const broker of brokers) {
    const pid = await getPoolId(broker.id, prisma);
    if (pid) poolIdSet.add(pid);
  }

  if (poolIdSet.size === 0) {
    return c.text('Broker pool not found', 404);
  }

  const poolIds = [...poolIdSet];

  // Ensure MQTT clients are active for each resolved pool
  for (const pid of poolIds) {
    const brokerConfig = await getBrokerConfig(pid);
    if (brokerConfig) {
      await ensureSiteClient(pid, brokerConfig);
    }
  }

  // Last-Event-ID for replay
  const lastEventId = c.req.header('Last-Event-ID');

  // Build SSE stream
  const stream = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();

      function send(data: string) {
        controller.enqueue(encoder.encode(data));
      }

      // Replay from Redis per pool if Last-Event-ID provided
      if (lastEventId) {
        for (const pid of poolIds) {
          readMessagesAfter(pid, '#', lastEventId, 100)
            .then((msgs) => {
              for (const msg of msgs) {
                send(`id: ${msg.id}\ndata: ${msg.payload}\n\n`);
              }
            })
            .catch(() => {});
        }
      }

      // Hydrate new connections with last-known values (no Last-Event-ID = manual reconnect)
      if (!lastEventId) {
        for (const pid of poolIds) {
          for (const msg of getRecent(pid, 60_000)) {
            send(`id: ${Date.now().toString()}\ndata: ${msg}\n\n`);
          }
        }
      }

      const handler: SseMessageHandler = (message: string) => {
        if (message.startsWith('retry:')) {
          send(`${message}\n`);
        } else {
          const eventId = Date.now().toString();
          send(`id: ${eventId}\ndata: ${message}\n\n`);
        }
      };

      for (const pid of poolIds) {
        sseFanout.subscribe(pid, handler);
      }

      // Cleanup on disconnect
      c.req.raw.signal?.addEventListener('abort', () => {
        for (const pid of poolIds) {
          sseFanout.unsubscribe(pid, handler);
          void onSseClientDisconnected(pid);
        }
        controller.close();
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': process.env.CORS_ORIGIN ?? '*',
    },
  });
});
