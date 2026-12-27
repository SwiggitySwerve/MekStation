/**
 * Phase-3 Campaign Smoke Walkthrough
 *
 * Scripted UAT per `~/.claude/plans/snappy-sprouting-giraffe.md` Phase 3:
 *
 *   - Creates a campaign via the campaign store (deterministic; bypasses
 *     the multi-step create wizard)
 *   - Walks every campaign sub-route (dashboard / personnel / forces /
 *     missions / mech-bay / repair-bay / medical-bay / salvage / hiring /
 *     finances / contract-market / prestige-morale / options)
 *   - Asserts each surface mounts without a critical console error and
 *     without an unhandled rejection
 *   - Deletes the test campaign on teardown so reruns are clean
 *
 * The plan calls Phase 3 "the deepest single-player loop". The scripted
 * walkthrough establishes the "every screen renders" floor. It does
 * not check behavior: state mutations, refit completion, prestige,
 * bankruptcy, server restart.
 *
 * @tags @game @smoke @playtest @campaign
 * @phase Phase 3 — Campaign Browser UAT
 */

import { test, expect, type Page } from '@playwright/test';

import { createTestCampaign, deleteCampaign } from './fixtures/campaign';
import { newErrorCapture } from './helpers/errorCapture';
import { gotoUntilLoaded as gotoCampaignRoute } from './helpers/navigation';

// =============================================================================
// Configuration
// =============================================================================

// Campaign route compilation in dev mode + the 13-route walk are the
// main cost; allow generous time.
test.setTimeout(120_000);

interface ICampaignSubRoute {
  /** URL suffix after `/gameplay/campaigns/${id}` */
  readonly path: string;
  /** Display label for test report + debug output */
  readonly label: string;
  /** Heading the page must show. */
  readonly headingPattern: RegExp;
}

const CAMPAIGN_SUBROUTES: readonly ICampaignSubRoute[] = [
  {
    path: '',
    label: 'Dashboard',
    headingPattern: /dashboard|campaign|overview/i,
  },
  { path: '/personnel', label: 'Personnel', headingPattern: /personnel/i },
  { path: '/forces', label: 'Forces', headingPattern: /forces/i },
  { path: '/missions', label: 'Missions', headingPattern: /missions/i },
  { path: '/mech-bay', label: 'Mech Bay', headingPattern: /mech bay/i },
  { path: '/repair-bay', label: 'Repair Bay', headingPattern: /repair/i },
  { path: '/medical-bay', label: 'Medical Bay', headingPattern: /medical/i },
  { path: '/salvage', label: 'Salvage', headingPattern: /salvage/i },
  { path: '/hiring', label: 'Hiring', headingPattern: /hiring|personnel/i },
  { path: '/finances', label: 'Finances', headingPattern: /finances|loans/i },
  {
    path: '/contract-market',
    label: 'Contract Market',
    headingPattern: /contract/i,
  },
  {
    path: '/prestige-morale',
    label: 'Prestige & Morale',
    headingPattern: /prestige|morale/i,
  },
  { path: '/options', label: 'Options', headingPattern: /options/i },
];

// =============================================================================
// Console-error filter
// =============================================================================

/** Same benign filter as e2e/app-routes.spec.ts + e2e/playtest-sp-smoke.spec.ts. */
function isCritical(err: string): boolean {
  return (
    !err.includes('favicon') &&
    !err.includes('404') &&
    !err.includes('service-worker') &&
    !err.includes('legacyBehavior') &&
    !err.includes('codemod') &&
    !/recoverable/i.test(err)
  );
}

// =============================================================================
// Helpers
// =============================================================================

async function gotoCampaignList(page: Page): Promise<void> {
  await page.goto('/gameplay/campaigns', { waitUntil: 'domcontentloaded' });
  await expect(
    page.getByRole('heading', { name: /campaigns/i }).first(),
  ).toBeVisible({ timeout: 15_000 });
}

// =============================================================================
// Scripted walkthrough
// =============================================================================

test.describe(
  'Phase 3 — Campaign smoke walkthrough',
  { tag: ['@playtest', '@campaign'] },
  () => {
    test(
      'creates a campaign and walks every sub-route without console errors',
      { tag: ['@game', '@smoke', '@playtest', '@campaign'] },
      async ({ page }) => {
        const cap = newErrorCapture(isCritical);
        cap.attach(page);

        // 1. Lobby / list page mounts
        await gotoCampaignList(page);

        // 2. Create a deterministic test campaign via the store (bypasses
        //    the create wizard so the spec stays small and stable). The
        //    fixture sets sensible defaults: name, faction=mercenary,
        //    cBills=1M, supplies=100, morale=75.
        const campaignId = await createTestCampaign(page, {
          name: `Phase-3 SP Smoke ${Date.now()}`,
        });
        expect(campaignId).toBeTruthy();

        // 3. Walk every sub-route. The smoke contract: each page mounts
        //    (heading visible) and emits no critical console errors.
        for (const route of CAMPAIGN_SUBROUTES) {
          const url = `/gameplay/campaigns/${campaignId}${route.path}`;
          await gotoCampaignRoute(page, url);
          await expect(page).toHaveURL(
            new RegExp(`${campaignId}${route.path}$`),
          );

          await expect(
            page.getByRole('heading', { name: route.headingPattern }).first(),
          ).toBeVisible();
        }

        // 4. Critical-error assertion across the entire walk
        const critical = cap.critical();
        expect(
          critical,
          `Critical errors across campaign walk:\n${critical.join('\n')}`,
        ).toEqual([]);

        // 5. Teardown — delete the test campaign so reruns start clean
        await deleteCampaign(page, campaignId);
      },
    );
  },
);
