import { expect, test } from '@playwright/test';
import { bumpDeviceTypeVersion, seedDeviceWithType, testBootstrapSkipIfMissing } from '../helpers/device-type-fixtures';

test.describe('Canvas node port-rename upgrade mapping', () => {
  const bootstrap = testBootstrapSkipIfMissing();
  test.skip(bootstrap.skip, bootstrap.reason);
  test.skip(true, 'requires system-admin auth fixture'); // TODO: wire system-admin auth state once fixture is available.

  test('port rename shows mapping UI and rewires edges', async ({ page, request }) => {
    const id = `e2e-port-rename-${Date.now()}`;
    await seedDeviceWithType(request, {
      id,
      displayName: 'Port Rename Type',
      manufacturer: 'ControlAI',
      model: 'M5',
      category: 'gateway',
      ports: [{ id: 'uplink-old', direction: 'out', portType: 'mqtt-topic', maxCount: 1, provides: ['mqtt-stream'], accepts: [] }],
    });

    await page.goto(process.env.E2E_CANVAS_URL ?? '/');
    await bumpDeviceTypeVersion(request, { id, mutate: 'rename-port', changeNote: 'rename for mapping test' });
    await page.reload();

    await page.getByText(/upgrade available/i).first().click();
    const modal = page.getByRole('dialog');
    await expect(modal.getByText(/port mapping/i)).toBeVisible();
    await modal.getByRole('combobox').first().click();
    await page.getByRole('option').first().click();
    await modal.getByRole('button', { name: /confirm upgrade/i }).click();

    await expect(page.locator('.react-flow__edge').first()).toBeVisible();
  });
});
