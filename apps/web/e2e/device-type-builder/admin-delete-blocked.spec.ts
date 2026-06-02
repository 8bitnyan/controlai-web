import { expect, test } from '@playwright/test';
import { seedDeviceWithType, testBootstrapSkipIfMissing } from '../helpers/device-type-fixtures';

test.describe('Admin device type delete blocked', () => {
  const bootstrap = testBootstrapSkipIfMissing();
  test.skip(bootstrap.skip, bootstrap.reason);
  test.skip(true, 'requires system-admin auth fixture'); // TODO: wire system-admin auth state once fixture is available.

  test('cannot delete type with references', async ({ page, request }) => {
    const id = `e2e-type-in-use-${Date.now()}`;
    await seedDeviceWithType(request, { id, displayName: 'In Use Type', manufacturer: 'ControlAI', model: 'M3', category: 'sensor' });

    await page.goto('/admin/device-types');
    const row = page.getByRole('row', { name: new RegExp(id, 'i') });
    const deleteButton = row.getByRole('button', { name: /delete/i });

    await expect(deleteButton).toBeDisabled();
    await row.hover();
    await expect(page.getByText(/references/i)).toBeVisible();
  });
});
