import { expect, test } from '@playwright/test';
import { bumpDeviceTypeVersion, seedDeviceWithType, testBootstrapSkipIfMissing } from '../helpers/device-type-fixtures';

test.describe('Canvas node upgrade flow', () => {
  const bootstrap = testBootstrapSkipIfMissing();
  test.skip(bootstrap.skip, bootstrap.reason);
  test.skip(true, 'requires system-admin auth fixture'); // TODO: wire system-admin auth state once fixture is available.

  test('single node can be upgraded from badge modal', async ({ page, request }) => {
    const id = `e2e-canvas-upgrade-${Date.now()}`;
    await seedDeviceWithType(request, { id, displayName: 'Canvas Upgrade Type', manufacturer: 'ControlAI', model: 'M4', category: 'sensor' });

    await page.goto(process.env.E2E_CANVAS_URL ?? '/');
    await bumpDeviceTypeVersion(request, { id, mutate: 'non-breaking-display-name', changeNote: 'e2e version bump' });
    await page.reload();

    const node = page.locator('.react-flow__node').filter({ hasText: new RegExp(id, 'i') }).first();
    await expect(node.getByText(/upgrade available/i)).toBeVisible();
    await node.getByText(/upgrade available/i).click();

    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible();
    await modal.getByRole('button', { name: /upgrade this node/i }).click();

    await expect(node.getByText(/upgrade available/i)).toHaveCount(0);
  });
});
