import { expect, test } from '@playwright/test';
import { seedDeviceType, testBootstrapSkipIfMissing } from '../helpers/device-type-fixtures';

test.describe('Admin device type non-breaking edit', () => {
  const bootstrap = testBootstrapSkipIfMissing();
  test.skip(bootstrap.skip, bootstrap.reason);
  test.skip(true, 'requires system-admin auth fixture'); // TODO: wire system-admin auth state once fixture is available.

  test('changes display name and bumps minor version', async ({ page, request }) => {
    const id = `e2e-builtin-nonbreaking-${Date.now()}`;
    await seedDeviceType(request, { id, displayName: 'Original Name', manufacturer: 'ControlAI', model: 'M1', category: 'sensor' });

    await page.goto(`/admin/device-types/${id}/edit`);
    await page.getByLabel(/display name/i).fill('Renamed (non-breaking)');
    await page.getByRole('button', { name: /^save$/i }).click();

    await page.goto('/admin/device-types');
    await expect(page.getByRole('row', { name: new RegExp(id, 'i') }).getByText(/1\.1/)).toBeVisible();
  });
});
