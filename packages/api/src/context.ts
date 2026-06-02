import type { inferAsyncReturnType } from '@trpc/server';
import { auth } from './auth';
import { prisma } from '@controlai-web/db';

export async function createTRPCContext(opts: { req: Request }) {
  const session = await auth.api.getSession({ headers: opts.req.headers });
  const userId = session?.user?.id ?? null;
  let isSystemAdmin = false;
  if (userId) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { isSystemAdmin: true } });
    isSystemAdmin = user?.isSystemAdmin ?? false;
  }

  return {
    prisma,
    userId,
    session: session ? { ...session, user: { ...session.user, isSystemAdmin } } : session,
    req: opts.req,
  };
}

export type TRPCContext = inferAsyncReturnType<typeof createTRPCContext>;
