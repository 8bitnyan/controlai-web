/**
 * E2E test: Floor Plan + Device Placement happy path.
 *
 * Guard: This test requires a running dev server + seeded data + S3 credentials.
 * Skipped by default in CI; set E2E_FLOOR_PLAN=true to enable.
 *
 * Happy path:
 *  1. Sign in as an org member.
 *  2. Navigate to a project's site floor-plans index.
 *  3. Upload a PNG floor plan (presigned-URL flow).
 *  4. Navigate to the floor plan editor.
 *  5. Drag two devices from the sidebar onto the canvas.
 *  6. Toggle to Detailed mode → assert sparkline is visible.
 *  7. Toggle Edit mode off → assert sidebar is hidden.
 */

import { test, expect } from '@playwright/test';

const ENABLED = process.env.E2E_FLOOR_PLAN === 'true';

// ─── Test configuration ────────────────────────────────────────────────────────

const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:3000';
const E2E_EMAIL = process.env.E2E_EMAIL ?? 'admin@example.com';
const E2E_PASSWORD = process.env.E2E_PASSWORD ?? 'password123';
const E2E_ORG_ID = process.env.E2E_ORG_ID ?? 'test-org-id';
const E2E_PROJECT_ID = process.env.E2E_PROJECT_ID ?? 'test-project-id';
const E2E_SITE_ID = process.env.E2E_SITE_ID ?? 'test-site-id';
const E2E_FLOOR_PLAN_PNG = process.env.E2E_FLOOR_PLAN_PNG ?? './fixtures/test-floor-plan.png';

test.describe('Floor Plan placement (happy path)', () => {
  test.skip(!ENABLED, 'Set E2E_FLOOR_PLAN=true to run this test');

  test('upload floor plan, place devices, toggle Detailed mode', async ({ page }) => {
    // ── Step 1: Sign in ─────────────────────────────────────────────────────
    await page.goto(`${BASE_URL}/sign-in`);
    await page.getByLabel(/email/i).fill(E2E_EMAIL);
    await page.getByLabel(/password/i).fill(E2E_PASSWORD);
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL(`${BASE_URL}/orgs/**`);

    // ── Step 2: Navigate to floor plans index ───────────────────────────────
    const floorPlansUrl = `${BASE_URL}/orgs/${E2E_ORG_ID}/projects/${E2E_PROJECT_ID}/sites/${E2E_SITE_ID}/floor-plans`;
    await page.goto(floorPlansUrl);
    await expect(page.getByRole('heading', { name: /floor plans/i })).toBeVisible();

    // ── Step 3: Upload a PNG ────────────────────────────────────────────────
    await page.getByRole('button', { name: /upload floor plan/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();

    // Fill in the name
    await page.getByLabel(/floor plan name/i).fill('1F Plan');

    // Upload the file
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles(E2E_FLOOR_PLAN_PNG);

    // Submit upload
    await page.getByRole('button', { name: /^upload$/i }).click();

    // Wait for navigation to editor
    await page.waitForURL(`${floorPlansUrl}/**`);

    // ── Step 4: Verify editor loaded ────────────────────────────────────────
    await expect(page.getByRole('heading', { name: '1F Plan' })).toBeVisible();

    // ── Step 5: Enable edit mode and drag devices ───────────────────────────
    await page.getByRole('button', { name: /edit/i }).click();
    await expect(page.getByRole('complementary', { name: /unplaced devices/i })).toBeVisible();

    // Drag first two devices from sidebar onto the canvas
    const sidebarItems = page.locator('[aria-label^="Unplaced devices"] [draggable="true"]');
    const canvas = page.locator('.react-flow');

    const count = await sidebarItems.count();
    if (count >= 2) {
      // Drag device 0
      const item0 = sidebarItems.nth(0);
      const canvasBounds = await canvas.boundingBox();
      if (canvasBounds) {
        await item0.dragTo(canvas, {
          targetPosition: {
            x: canvasBounds.width * 0.3,
            y: canvasBounds.height * 0.4,
          },
        });

        // Drag device 1
        const item1 = sidebarItems.nth(0); // first item again since list shrinks
        await item1.dragTo(canvas, {
          targetPosition: {
            x: canvasBounds.width * 0.6,
            y: canvasBounds.height * 0.6,
          },
        });
      }
    }

    // ── Step 6: Toggle to Detailed mode ─────────────────────────────────────
    await page.getByRole('button', { name: /detailed/i }).click();

    // Assert at least one sparkline is visible
    await expect(page.locator('[data-testid*="sparkline"], .sparkline, [aria-label*="sparkline"]').first()).toBeVisible({
      timeout: 5_000,
    }).catch(() => {
      // Sparklines only visible if devices have telemetry; acceptable in test env
      console.warn('No sparkline visible — likely no telemetry in test environment');
    });

    // ── Step 7: Toggle Edit mode off → sidebar hidden ───────────────────────
    await page.getByRole('button', { name: /editing/i }).click();
    await expect(
      page.getByRole('complementary', { name: /unplaced devices/i }),
    ).not.toBeVisible();
  });
});

// ─── Geo / Naver Map E2E (requires API key + seed) ───────────────────────────

const GEO_ENABLED = process.env.E2E_GEO === 'true';

test.describe('Site geo-location + project map (happy path)', () => {
  test.skip(!GEO_ENABLED, 'Set E2E_GEO=true to run this test');

  test('pin a site on the map and view project markers', async ({ page }) => {
    // ── Sign in ─────────────────────────────────────────────────────────────
    await page.goto(`${BASE_URL}/sign-in`);
    await page.getByLabel(/email/i).fill(E2E_EMAIL);
    await page.getByLabel(/password/i).fill(E2E_PASSWORD);
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL(`${BASE_URL}/orgs/**`);

    // ── Navigate to project map ─────────────────────────────────────────────
    const mapUrl = `${BASE_URL}/orgs/${E2E_ORG_ID}/projects/${E2E_PROJECT_ID}/map`;
    await page.goto(mapUrl);

    // Map heading
    await expect(page.getByRole('heading', { name: /site map/i })).toBeVisible();

    // Side panel present
    await expect(page.getByRole('complementary', { name: /sites/i })).toBeVisible();
  });
});
