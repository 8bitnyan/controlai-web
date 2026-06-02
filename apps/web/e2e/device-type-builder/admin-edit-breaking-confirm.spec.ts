import { expect, test } from '@playwright/test';
import { seedDeviceType, testBootstrapSkipIfMissing } from '../helpers/device-type-fixtures';

test.describe('Admin device type breaking edit confirm', () => {
  const bootstrap = testBootstrapSkipIfMissing();
  test.skip(bootstrap.skip, bootstrap.reason);
  test.skip(true, 'requires system-admin auth fixture'); // TODO: wire system-admin auth state once fixture is available.

  test('removing port requires confirmation and bumps major version', async ({ page, request }) => {
    const id = `e2e-builtin-breaking-${Date.now()}`;
    await seedDeviceType(request, {
      id,
      displayName: 'Breaking Candidate',
      manufacturer: 'ControlAI',
      model: 'M2',
      category: 'sensor',
      ports: [{ id: 'out-1', direction: 'out', portType: 'analog', maxCount: 1, provides: ['metric-stream'], accepts: [] }],
    });

    await page.goto(`/admin/device-types/${id}/edit`);
    await page.getByRole('button', { name: /delete port/i }).first().click();
    await page.getByRole('button', { name: /^save$/i }).click();

    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible();
    await expect(modal.getByText(/port_removed|breaking/i)).toBeVisible();
    await modal.getByLabel(/i understand/i).check();
    await modal.getByLabel(/change note/i).fill('Intentional breaking change for e2e');
    await modal.getByRole('button', { name: /confirm/i }).click();

    await page.goto('/admin/device-types');
    await expect(page.getByRole('row', { name: new RegExp(id, 'i') }).getByText(/2\.0/)).toBeVisible();
  });
});
