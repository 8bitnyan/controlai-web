export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  // Next.js 15 enables instrumentation hook by default; no next.config.ts toggle required.

  const { runCleanupTick } = await import('./lib/cron/cleanup-failed-provisions');
  const { reconcileOrphans } = await import('./lib/cron/cleanup-failed-provisions');
  const { prisma } = await import('@controlai-web/db');

  const bootstrapKey = Symbol.for('controlai.bootstrap-admin.attempted');
  if (!(globalThis as Record<symbol, boolean>)[bootstrapKey]) {
    (globalThis as Record<symbol, boolean>)[bootstrapKey] = true;
    try {
      const bootstrapModule = await import('@controlai-web/api/lib/bootstrap-admin').catch(() => import('@controlai-web/api'));
      const result = await bootstrapModule.bootstrapAdmin(prisma);
      if (result.bootstrapped || result.adminUserId || result.adminOrgId || result.adminInstanceId || result.systemRootBrokerId) {
        console.log('[bootstrapAdmin]', {
          bootstrapped: result.bootstrapped,
          adminUserId: result.adminUserId,
          adminOrgId: result.adminOrgId,
          adminInstanceId: result.adminInstanceId,
          systemRootBrokerId: result.systemRootBrokerId,
        });
      }
    } catch (error) {
      console.error('[bootstrapAdmin]', error);
    }
  }

  const cleanupKey = Symbol.for('controlai.cleanup-failed-provisions.scheduled');
  if (!(globalThis as Record<symbol, boolean>)[cleanupKey]) {
    (globalThis as Record<symbol, boolean>)[cleanupKey] = true;
    const tick = () => {
      void runCleanupTick(prisma).catch((error) => {
        console.error('[cleanup-tick]', error);
      });
    };
    setInterval(tick, 60 * 60 * 1000);
    tick();
  }

  const orphanKey = Symbol.for('controlai.reconcile-orphans.scheduled');
  if ((globalThis as Record<symbol, boolean>)[orphanKey]) return;
  (globalThis as Record<symbol, boolean>)[orphanKey] = true;

  const orphanTick = () => {
    void reconcileOrphans(prisma).catch((error) => {
      console.error('[orphan-reconciliation-tick]', error);
    });
  };

  setInterval(orphanTick, 60 * 60 * 1000);
  orphanTick();
}
