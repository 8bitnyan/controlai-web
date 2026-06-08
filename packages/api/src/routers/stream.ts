import { TRPCError } from '@trpc/server';
import { observable, type Observable } from '@trpc/server/observable';
import { z } from 'zod';
import { SignJWT } from 'jose';
import { router, orgProcedure, protectedProcedure } from '../trpc';
import { onDeviceTypeChanged, type DeviceTypeChangedEvent } from '../lib/event-bus';

// Warn at startup if STREAM_JWT_SECRET is absent.
if (!process.env.STREAM_JWT_SECRET) {
  console.warn(
    '[stream] STREAM_JWT_SECRET is not set — stream JWT minting will fail at runtime. Set this env var before going to production.',
  );
}

// Read SIMULATOR_PUBLIC_URL once at startup (stable config; not toggled per-test).
const SIMULATOR_PUBLIC_URL = process.env.SIMULATOR_PUBLIC_URL ?? 'http://localhost:4001';

// Both secrets/URLs are read per-request so they can be set in tests without
// reloading the module (vi.stubEnv / direct assignment).
function getStreamJwtSecret(): string | undefined {
  return process.env.STREAM_JWT_SECRET;
}

function getMqttBridgePublicUrl(): string | undefined {
  return process.env.MQTT_BRIDGE_PUBLIC_URL;
}

export const streamRouter = router({
  siteGroupToken: orgProcedure
    .input(z.object({ orgId: z.string().cuid(), siteGroupId: z.string().cuid() }))
    .mutation(async ({ ctx, input }) => {
      const jwtSecret = getStreamJwtSecret();
      if (!jwtSecret) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'STREAM_JWT_SECRET is not configured' });
      const sg = await ctx.prisma.site.findFirst({ where: { id: input.siteGroupId, project: { orgId: ctx.orgId! } }, select: { id: true } });
      if (!sg) throw new TRPCError({ code: 'NOT_FOUND' });
      const secret = new TextEncoder().encode(jwtSecret);
      const now = Math.floor(Date.now() / 1000);
      const exp = now + 300;
      const token = await new SignJWT({ kind: 'siteGroupInbound', siteGroupId: sg.id, siteId: sg.id, userId: ctx.userId }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt(now).setExpirationTime(exp).sign(secret);
      const bridgeUrl = getMqttBridgePublicUrl();
      const streamUrl = bridgeUrl
        ? `${bridgeUrl}/sites/${sg.id}/stream`
        : `${SIMULATOR_PUBLIC_URL}/sitegroups/${sg.id}/inbound`;
      return { token, expiresAt: new Date(exp * 1000).toISOString(), streamUrl };
    }),
  // Alias introduced by restructure-site-hierarchy; JWT claim name `siteGroupId` is intentionally preserved as a wire contract.
  siteToken: orgProcedure
    .input(z.object({ orgId: z.string().cuid(), siteId: z.string().cuid() }))
    .mutation(async ({ ctx, input }) => {
      const jwtSecret = getStreamJwtSecret();
      if (!jwtSecret) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'STREAM_JWT_SECRET is not configured' });
      const sg = await ctx.prisma.site.findFirst({ where: { id: input.siteId, project: { orgId: ctx.orgId! } }, select: { id: true } });
      if (!sg) throw new TRPCError({ code: 'NOT_FOUND' });
      const secret = new TextEncoder().encode(jwtSecret);
      const now = Math.floor(Date.now() / 1000);
      const exp = now + 300;
      const token = await new SignJWT({ kind: 'siteGroupInbound', siteGroupId: sg.id, siteId: sg.id, userId: ctx.userId }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt(now).setExpirationTime(exp).sign(secret);
      const bridgeUrl = getMqttBridgePublicUrl();
      const streamUrl = bridgeUrl
        ? `${bridgeUrl}/sites/${sg.id}/stream`
        : `${SIMULATOR_PUBLIC_URL}/sitegroups/${sg.id}/inbound`;
      return { token, expiresAt: new Date(exp * 1000).toISOString(), streamUrl };
    }),
  deviceTypeOnChanged: protectedProcedure.subscription((): Observable<DeviceTypeChangedEvent, unknown> => {
    return observable<DeviceTypeChangedEvent>((emit) => {
      const off = onDeviceTypeChanged((event) => {
        emit.next(event);
      });
      return () => off();
    });
  }),
});
