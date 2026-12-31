/**
 * Campaign System E2E Tests
 *
 * Tests for campaign list, creation, detail, and management functionality.
 *
 * @tags @campaign
 */

import { test, expect, type Page } from '@playwright/test';

import { createTestCampaign, deleteCampaign } from './fixtures/campaign';
import {
  CampaignCreatePage,
  CampaignListPage,
  CampaignListReadPage,
} from './pages/campaign.page';

// =============================================================================
// Test Configuration
// =============================================================================

test.setTimeout(30000);

// Helper to ensure store is available before tests
async function waitForStoreReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const win = window as unknown as {
        __ZUSTAND_STORES__?: { campaign?: unknown };
      };
      return win.__ZUSTAND_STORES__?.campaign !== undefined;
    },
    undefined,
    { timeout: 10000 },
  );
}

// =============================================================================
// Campaign List Page Tests
// =============================================================================

test.describe('Campaign List Page @smoke @campaign', () => {
  let listPage: CampaignListPage;
  let listReadPage: CampaignListReadPage;

  test.beforeEach(async ({ page }) => {
    listPage = new CampaignListPage(page);
    listReadPage = new CampaignListReadPage(page);
    await listPage.navigate();
    await waitForStoreReady(page);
  });

  test('navigates to campaigns list page', async ({ page }) => {
    // Page should load with title
    await expect(page).toHaveURL(/\/gameplay\/campaigns$/);
    await expect(
      page.getByRole('heading', { name: /campaigns/i }),
    ).toBeVisible();
  });

  test('displays empty state when no campaigns exist', async () => {
    // Should show empty state or no campaign cards
    const cardCount = await listReadPage.getCardCount();
    if (cardCount === 0) {
      const emptyVisible = await listReadPage.isEmptyStateVisible();
      expect(emptyVisible).toBe(true);
    }
  });

  test('shows create campaign button', async ({ page }) => {
    // Create button should be visible
    await expect(page.getByTestId('create-campaign-btn')).toBeVisible();
  });

  test('keeps a campaign only this browser has when another is created', async ({
    page,
  }) => {
    // Neither campaign is on the server. The browser stores one open campaign,
    // so the first one is put aside when the second one takes its place.
    const alpha = await createTestCampaign(page, {
      name: 'Alpha Strike Force',
    });
    await listPage.navigate();
    const beta = await createTestCampaign(page, { name: 'Beta Recon Unit' });
    await listPage.navigate();

    const campaigns = [
      { id: alpha, name: 'Alpha Strike Force' },
      { id: beta, name: 'Beta Recon Unit' },
    ];
    for (const { id, name } of campaigns) {
      const card = page.getByTestId(`campaign-card-${id}`);
      await expect(card).toHaveCount(1);
      await expect(card.getByRole('heading')).toHaveText(name);
      await expect(card).toContainText('Only in this browser.');
    }
    // Nor is either listed a second time under another ID.
    const names = await listReadPage.getCampaignNames();
    expect(
      names.filter((name) => campaigns.some((one) => one.name === name)),
    ).toEqual(['Alpha Strike Force', 'Beta Recon Unit']);

    for (const { id } of campaigns) await deleteCampaign(page, id);
    await listPage.navigate();
    await expect(page.getByTestId('create-campaign-btn')).toBeVisible();
    for (const { id } of campaigns)
      await expect(page.getByTestId(`campaign-card-${id}`)).toHaveCount(0);
  });
});

// =============================================================================
// Campaign Creation Tests
// =============================================================================

test.describe('Campaign Creation @smoke @campaign', () => {
  let listPage: CampaignListPage;
  let createPage: CampaignCreatePage;

  test.beforeEach(async ({ page }) => {
    listPage = new CampaignListPage(page);
    createPage = new CampaignCreatePage(page);
    await listPage.navigate();
    await waitForStoreReady(page);
  });

  test('navigates to create page from list', async ({ page }) => {
    await listPage.clickCreateButton();
    await expect(page).toHaveURL(/\/gameplay\/campaigns\/create$/);
  });

  test('creates campaign through wizard', async ({ page }) => {
    await createPage.navigate();

    // Step 1: Basic Info
    await createPage.fillName('E2E Test Campaign');
    await createPage.fillDescription('Created via E2E test');
    await page.getByTestId('wizard-next-btn').click();

    // Step 2: Type - keep the default Mercenary Company type
    await page.getByTestId('wizard-next-btn').click();

    // Step 3: Template - select custom
    await page.getByTestId('template-custom').click();
    await page.getByTestId('wizard-next-btn').click();

    // Step 4: Roster (skip for now)
    await page.getByTestId('wizard-next-btn').click();

    // Step 5: Review and submit
    await page.getByTestId('wizard-submit-btn').click();

    // Should redirect to campaign detail
    await expect(page).toHaveURL(/\/gameplay\/campaigns\/[^/]+$/);
    await expect(page.getByTestId('page-title')).toContainText(
      'E2E Test Campaign',
    );
  });

  test('validates required fields', async ({ page }) => {
    await createPage.navigate();

    // Try to proceed without name
    await page.getByTestId('wizard-next-btn').click();

    // Should show error
    const hasError = await createPage.hasFieldError('name');
    expect(hasError).toBe(true);
  });

  test('can cancel campaign creation', async ({ page }) => {
    await createPage.navigate();
    await createPage.fillName('Campaign to Cancel');

    // Click cancel
    await page.getByTestId('wizard-cancel-btn').click();
    await page.getByRole('button', { name: 'Discard', exact: true }).click();

    // Should return to list
    await expect(page).toHaveURL(/\/gameplay\/campaigns$/);
  });
});

// =============================================================================
// Campaign Detail Page Tests
// =============================================================================

test.describe('Campaign Detail Page @campaign', () => {
  let listPage: CampaignListPage;
  let campaignId: string;

  test.beforeEach(async ({ page }) => {
    listPage = new CampaignListPage(page);
    // Navigate to list first to ensure store is initialized
    await listPage.navigate();
    await waitForStoreReady(page);

    // Create a campaign for detail tests via store
    campaignId = await createTestCampaign(page, {
      name: 'Detail Test Campaign',
      description: 'Campaign for detail page tests',
      cBills: 5000000,
      supplies: 150,
      morale: 80,
    });

    // Wait for the campaign created in this setup, not an unrelated persisted card.
    await page
      .getByTestId(`campaign-card-${campaignId}`)
      .waitFor({ state: 'visible', timeout: 10000 });
  });

  test.afterEach(async ({ page }) => {
    // Cleanup
    try {
      await deleteCampaign(page, campaignId);
    } catch {
      // Campaign may already be deleted
    }
  });

  // The campaign detail route now mounts CampaignDashboardPage
  // (src/pages/gameplay/campaigns/[id]/index.tsx) — the old tabbed
  // CampaignOverviewTab surface (tab-overview/tab-audit, resources-card,
  // campaign-status) is no longer mounted anywhere. These tests pin the
  // CURRENT dashboard contract.
  test('displays campaign dashboard via list click', async ({ page }) => {
    // Navigate to detail by clicking on campaign card in list
    await listPage.clickCampaignCard(campaignId);
    await page.waitForLoadState('networkidle');

    // PageLayout title carries the campaign name
    // (CampaignDashboardPage.tsx: title={campaign.name})
    await expect(page.getByTestId('page-title')).toHaveText(
      'Detail Test Campaign',
    );

    // The dashboard card grid mounts (CampaignDashboard.tsx)
    await expect(page.getByTestId('campaign-dashboard')).toBeVisible();
  });

  test('displays campaign finances via list click', async ({ page }) => {
    // Navigate via list click
    await listPage.clickCampaignCard(campaignId);
    await page.waitForLoadState('networkidle');

    // Finances card replaces the old resources-card surface; the balance
    // renders Money.format() of the fixture's startingFunds
    // (Money.ts format(): "<amount> C-bills").
    await expect(page.getByTestId('dashboard-card-finances')).toBeVisible();
    await expect(page.getByTestId('finances-balance')).toHaveText(
      '5,000,000 C-bills',
    );
  });

  test('audit feed stays unmounted for a fresh campaign', async ({ page }) => {
    // Navigate via list click first
    await listPage.clickCampaignCard(campaignId);
    await page.waitForLoadState('networkidle');

    // The dashboard's DailyBattleAuditFeed renders nothing while the ledger
    // is empty, and a fresh campaign has no entries.
    await expect(page.getByTestId('campaign-dashboard')).toBeVisible();
    await expect(page.getByTestId('daily-battle-audit-feed')).toHaveCount(0);
  });

  test('deletes campaign from routed dashboard after confirmation', async ({
    page,
  }) => {
    await listPage.clickCampaignCard(campaignId);
    await page.waitForLoadState('networkidle');

    await expect(page.getByTestId('delete-campaign-btn')).toBeVisible();
    await page.getByTestId('delete-campaign-btn').click();
    await expect(page.getByTestId('delete-confirm-dialog')).toBeVisible();

    await page.getByTestId('cancel-delete-btn').click();
    await expect(page.getByTestId('delete-confirm-dialog')).toHaveCount(0);

    await page.getByTestId('delete-campaign-btn').click();
    await page.getByTestId('confirm-delete-btn').click();

    await expect(page).toHaveURL(/\/gameplay\/campaigns$/);
    await expect(page.getByTestId(`campaign-card-${campaignId}`)).toHaveCount(
      0,
    );
  });
});

// Mission launch and readiness are covered by the flow audits and playtest
// helpers, and the /audit/timeline page by replay-player.spec.ts.
