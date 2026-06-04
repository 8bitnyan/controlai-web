import { test, expect } from '@playwright/test';

/**
 * E2E: Canvas device registration happy path
 *
 * Flow:
 *  1. Sign in as OWNER
 *  2. Navigate to a pipeline canvas that has an UNREGISTERED device node
 *  3. Assert the construction-line hatch overlay is visible on the node
 *  4. Click the node to open the Node Detail dialog
 *  5. Assert the "Assign device" section lists a discovered device match
 *  6. Click "Assign" → assert the node reads REGISTERED
 *
 * NOTE: This test requires a seeded database with:
 *   - An org with a site group + canvas
 *   - An UNREGISTERED Device node with a known deviceTypeId
 *   - A NEW IncomingDevice row in the same broker pool whose firmware type
 *     strictly matches the node's device type
 *
 * In CI, this test is skipped unless E2E_CANVAS_REGISTER=true is set.
 * The existing pipeline tests (pipeline-apply.spec.ts, node-palette-drag.spec.ts)
 * use the same seeded environment and can be run alongside this stub.
 */

const RUN_CANVAS_REGISTER_E2E = process.env.E2E_CANVAS_REGISTER === 'true';

test.describe('Canvas device registration', () => {
  test.skip(!RUN_CANVAS_REGISTER_E2E, 'Set E2E_CANVAS_REGISTER=true to run canvas registration E2E');

  test('unregistered node shows construction overlay → assign discovered device → node becomes REGISTERED', async ({ page }) => {
    // ── Sign in ──────────────────────────────────────────────────────────────
    await page.goto('/sign-in');
    await page.getByLabel('Email').fill('admin@localhost.dev');
    await page.getByLabel('Password').fill('devpassword');
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL(/\/(orgs|setup)/);

    const url = page.url();
    const orgIdMatch = url.match(/orgs\/([^/]+)/);
    if (!orgIdMatch) { test.skip(); return; }
    const orgId = orgIdMatch[1];

    // ── Navigate to canvas ───────────────────────────────────────────────────
    // The E2E seed creates a project named "E2E Project" and a site "E2E Site"
    await page.goto(`/orgs/${orgId}/projects`);
    await page.getByText('E2E Project').click();
    // Navigate to the canvas page for the seeded site group
    await page.getByText('E2E Site').click();
    await page.waitForURL(/canvas|pipeline/);

    // ── Step 3: Construction overlay visible on unregistered node ────────────
    // The hatch overlay is an aria-hidden element; check via its style attribute
    const hatchOverlay = page.locator('[aria-hidden="true"][class*="pointer-events-none"]').first();
    await expect(hatchOverlay).toBeVisible({ timeout: 10_000 });

    // ── Step 4: Open node detail dialog ──────────────────────────────────────
    // Click the UNREGISTERED node (it carries the "Unregistered" status label)
    const unregisteredNode = page.locator('[class*="border-dashed"]').first();
    await unregisteredNode.click();

    // The Node Detail dialog should open
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });

    // ── Step 5: Assign device section lists a match ───────────────────────────
    await expect(page.getByText('Assign device')).toBeVisible({ timeout: 5_000 });

    // Wait for the discovered device row to appear (the seeded IncomingDevice)
    const assignButton = page.getByRole('button', { name: /Assign/i }).first();
    await expect(assignButton).toBeVisible({ timeout: 10_000 });

    // ── Step 6: Assign → node becomes REGISTERED ─────────────────────────────
    await assignButton.click();

    // Dialog should close after successful assignment
    await expect(page.getByRole('dialog')).toBeHidden({ timeout: 10_000 });

    // Success toast should appear
    await expect(page.getByText(/Device assigned successfully/i)).toBeVisible({ timeout: 5_000 });

    // The node on the canvas should no longer show the dashed border
    // (it should now have a solid border or no longer be UNREGISTERED)
    await expect(page.locator('[class*="border-dashed"]')).toHaveCount(0, { timeout: 5_000 });
  });
});
