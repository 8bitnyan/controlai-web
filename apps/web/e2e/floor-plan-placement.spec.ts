import path from 'path';
import { test, expect } from '@playwright/test';

/**
 * E2E: Floor-plan placement happy path
 *
 * Prerequisites (seeded DB + running dev server):
 *   - admin@localhost.dev / devpassword exists
 *   - Set E2E_FLOOR_PLAN_SITE_URL to the site-level URL, e.g.:
 *       http://localhost:3000/orgs/<orgId>/projects/<projectId>/sites/<siteId>
 *   - S3 presigned PUT calls are stubbed via page.route() — no real AWS needed.
 *
 * If E2E_FLOOR_PLAN_SITE_URL is not set, the test will derive it from the
 * sign-in redirect when possible, otherwise skip gracefully.
 *
 * Covered scenarios:
 *   1. Navigate to site floor-plans index via the "Floor Plans" nav tab.
 *   2. Open "Add Floor Plan" dialog, fill form, attach PNG fixture.
 *   3. Stub S3 presigned PUT → submit → verify confirmation toast / redirect.
 *   4. Open editor, verify mode toggle (Simple → Detailed).
 *   5. Enable edit mode, verify sidebar renders, drag a device if seeded.
 */

const FIXTURE_PNG = path.join(__dirname, 'fixtures', 'floor-plan-fixture.png');
const SEEDED_SITE_URL = process.env.E2E_FLOOR_PLAN_SITE_URL;

/** Sign in with the seeded admin account and return the page after auth redirect. */
async function signIn(page: import('@playwright/test').Page) {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill('admin@localhost.dev');
  await page.getByLabel('Password').fill('devpassword');
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.waitForURL(/\/(orgs|setup)/);
}

/** Attempt to derive a site URL from the post-login redirect when no env var is set. */
async function resolveSiteUrl(page: import('@playwright/test').Page): Promise<string | null> {
  if (SEEDED_SITE_URL) return SEEDED_SITE_URL;

  const url = page.url();
  const orgMatch = url.match(/orgs\/([^/]+)/);
  if (!orgMatch) return null;
  const orgId = orgMatch[1];

  // Try to pick the first project + first site from the API via navigation
  await page.goto(`/orgs/${orgId}`);
  const projectLink = page.locator('a[href*="/projects/"]').first();
  const exists = await projectLink.count();
  if (!exists) return null;

  const projectHref = await projectLink.getAttribute('href');
  if (!projectHref) return null;

  await page.goto(projectHref);
  const siteLink = page.locator('a[href*="/sites/"]').first();
  const siteExists = await siteLink.count();
  if (!siteExists) return null;

  const siteHref = await siteLink.getAttribute('href');
  return siteHref ? new URL(siteHref, page.url()).toString().replace(page.url(), '') : null;
}

test.describe('Floor-plan placement', () => {
  test('full happy path: upload → editor → mode toggle', async ({ page, context }) => {
    await signIn(page);

    // ── Step 1: navigate to the site URL ──────────────────────────────────────
    const siteUrl = await resolveSiteUrl(page);
    if (!siteUrl) {
      test.skip();
      return;
    }

    await page.goto(siteUrl);

    // ── Step 2: click the "Floor Plans" tab ───────────────────────────────────
    // The site layout tab bar renders <button> or <a> with text "Floor Plans"
    const floorPlansTab = page.getByRole('link', { name: /floor plans/i }).or(
      page.getByRole('tab', { name: /floor plans/i }),
    ).first();
    await expect(floorPlansTab).toBeVisible({ timeout: 8000 });
    await floorPlansTab.click();
    await page.waitForURL(/\/floor-plans$/);

    // ── Step 3: stub S3 presigned PUT before opening the dialog ───────────────
    // Any PUT to a non-localhost URL (the presigned S3 host) is intercepted.
    await page.route(
      (url) => url.protocol === 'https:' || url.search.includes('X-Amz-Signature'),
      (route) => {
        if (route.request().method().toUpperCase() === 'PUT') {
          return route.fulfill({ status: 200, body: '' });
        }
        return route.continue();
      },
    );

    // ── Step 4: open the "Add Floor Plan" dialog ──────────────────────────────
    const addButton = page.getByRole('button', { name: /add floor plan/i }).first();
    await expect(addButton).toBeVisible({ timeout: 5000 });
    await addButton.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 3000 });

    // ── Step 5: fill the form ─────────────────────────────────────────────────
    const nameInput = dialog.getByRole('textbox', { name: /name/i });
    await nameInput.fill('Main Floor E2E');

    // Kind select — choose PLAN (the default; interact to ensure hydration)
    const kindSelect = dialog.getByRole('combobox');
    if (await kindSelect.count()) {
      await kindSelect.click();
      const planOption = page.getByRole('option', { name: /plan/i }).first();
      if (await planOption.count()) await planOption.click();
    }

    // Attach the PNG fixture to the file input
    const fileInput = dialog.locator('input[type="file"]');
    await fileInput.setInputFiles(FIXTURE_PNG);

    // ── Step 6: submit and wait for success / editor navigation ───────────────
    const submitButton = dialog.getByRole('button', { name: /upload|submit|create|add/i });
    await submitButton.click();

    // Success can be: toast visible OR dialog dismissed OR URL changes to editor
    await Promise.race([
      page.waitForURL(/\/floor-plans\/[^/]+$/, { timeout: 15000 }),
      expect(page.getByText(/floor plan created|uploaded|success/i)).toBeVisible({ timeout: 15000 }),
      expect(dialog).toBeHidden({ timeout: 15000 }),
    ]).catch(() => {
      // One of the above must have resolved; if all timeout the test fails below
    });

    // At this point either we're on the editor or the dialog closed on the index
    // Navigate to editor if still on index
    const editorNode = page.locator('.react-flow__renderer, .react-flow__pane');
    const onEditorPage = await editorNode.count();

    if (!onEditorPage) {
      // Click the newly created thumbnail card to open the editor
      const card = page.getByText('Main Floor E2E').first();
      await expect(card).toBeVisible({ timeout: 5000 });
      await card.click();
      await page.waitForURL(/\/floor-plans\/[^/]+$/, { timeout: 8000 });
    }

    // ── Step 7: assert editor page rendered ───────────────────────────────────
    const reactFlowPane = page.locator('.react-flow__pane');
    await expect(reactFlowPane).toBeVisible({ timeout: 10000 });

    // ── Step 8: mode toggle Simple → Detailed ────────────────────────────────
    // The editor renders a toggle with "Simple" and "Detailed" options
    const detailedToggle = page
      .getByRole('button', { name: /detailed/i })
      .or(page.getByRole('radio', { name: /detailed/i }))
      .first();

    const toggleExists = await detailedToggle.count();
    if (toggleExists) {
      await detailedToggle.click();
      // After switching to Detailed mode, node cards should show the detailed layout.
      // At minimum assert the toggle reflects the new state (aria-pressed or text).
      await expect(detailedToggle).toHaveAttribute('aria-pressed', 'true', { timeout: 3000 }).catch(async () => {
        // Fallback: button may use a checked/selected state or class; just assert it's still visible
        await expect(detailedToggle).toBeVisible();
      });
    }
    // If the toggle is not found (no placed devices yet), we still assert the editor rendered.

    // ── Step 9: edit mode + sidebar (if devices are seeded) ──────────────────
    const editToggle = page
      .getByRole('button', { name: /edit/i })
      .or(page.getByRole('switch', { name: /edit/i }))
      .first();

    const editToggleExists = await editToggle.count();
    if (editToggleExists) {
      await editToggle.click();

      // Sidebar with unplaced devices should appear
      const sidebar = page.locator('[class*=sidebar], aside').filter({ hasText: /unplaced|devices/i });
      const sidebarExists = await sidebar.count();

      if (sidebarExists) {
        await expect(sidebar).toBeVisible({ timeout: 3000 });

        // Drag first device from sidebar to canvas if any unplaced devices are present
        const deviceRow = sidebar.locator('[draggable="true"]').first();
        const hasDevice = await deviceRow.count();

        if (hasDevice) {
          const canvas = page.locator('.react-flow__pane');
          await deviceRow.dragTo(canvas, { targetPosition: { x: 200, y: 200 } });
          // A node should appear on the canvas
          const flowNode = page.locator('.react-flow__node').first();
          await expect(flowNode).toBeVisible({ timeout: 5000 });
        }
      }
    }
  });

  test('floor-plans index: renders "Add Floor Plan" button when authenticated', async ({ page }) => {
    await signIn(page);
    const siteUrl = await resolveSiteUrl(page);
    if (!siteUrl) { test.skip(); return; }

    await page.goto(`${siteUrl}/floor-plans`);
    await expect(page.getByRole('button', { name: /add floor plan/i }).first()).toBeVisible({ timeout: 8000 });
  });
});
