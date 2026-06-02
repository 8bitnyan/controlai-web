import { expect, test } from '@playwright/test';
import { testBootstrapSkipIfMissing } from '../helpers/device-type-fixtures';

test.describe('Admin device type create', () => {
  const bootstrap = testBootstrapSkipIfMissing();
  test.skip(bootstrap.skip, bootstrap.reason);
  test.skip(true, 'requires system-admin auth fixture'); // TODO: wire system-admin auth state once fixture is available.

  test('creates a new sensor type and redirects to edit page', async ({ page }) => {
    await page.goto('/admin/device-types/new');

    await page.getByLabel(/^id$/i).fill(`e2e-sensor-${Date.now()}`);
    await page.getByLabel(/display name/i).fill('E2E Sensor');
    await page.getByLabel(/manufacturer/i).fill('ControlAI');
    await page.getByLabel(/model/i).fill('S-100');
    await page.getByLabel(/category/i).click();
    await page.getByRole('option', { name: /sensor/i }).click();

    await page.getByRole('button', { name: /add port/i }).click();
    await page.getByLabel(/port id/i).last().fill('out-1');

    await page.getByRole('button', { name: /^save$/i }).click();

    await expect(page).toHaveURL(/\/admin\/device-types\/.*\/edit/);
    await expect(page.getByText(/created/i)).toBeVisible();
  });
});
