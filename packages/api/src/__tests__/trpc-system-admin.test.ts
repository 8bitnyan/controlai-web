import { describe, expect, it } from 'vitest';
import { initTRPC, TRPCError } from '@trpc/server';

type Ctx = { session: any };
const t = initTRPC.context<Ctx>().create();
const isAuthed = t.middleware(({ ctx, next }) => {
  if (!ctx.session?.user) throw new TRPCError({ code: 'UNAUTHORIZED' });
  return next();
});
const isSystemAdmin = t.middleware(({ ctx, next }) => {
  if (!ctx.session?.user?.isSystemAdmin) throw new TRPCError({ code: 'FORBIDDEN' });
  return next();
});
const r = t.router({ ok: t.procedure.use(isAuthed).use(isSystemAdmin).query(() => 'ok') });

describe('system admin middleware semantics', () => {
  it('unauth => UNAUTHORIZED', async () => {
    await expect(r.createCaller({ session: null }).ok()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });
  it('non-sysadmin => FORBIDDEN', async () => {
    await expect(r.createCaller({ session: { user: { id: 'u1', isSystemAdmin: false } } }).ok()).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
  it('sysadmin => OK', async () => {
    await expect(r.createCaller({ session: { user: { id: 'u1', isSystemAdmin: true } } }).ok()).resolves.toBe('ok');
  });
});
