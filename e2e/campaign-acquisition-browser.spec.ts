/**
 * Strict Campaign Acquisition Browser Proof
 *
 * Browser-drives the acquisition shopping-list UI: add a request, survive a
 * route reload, process a due delivery through the campaign day pipeline, and
 * prove the delivered part materializes into acquisition inventory.
 *
 * @tags @campaign @economy @strict
 */

import { expect, test, type Page } from '@playwright/test';

import { withBrowserDiagnostics } from './helpers/browserDiagnostics';

const CAMPAIGN_ACQUISITION_NAVIGATION_TIMEOUT_MS = 90_000;

test.setTimeout(150_000);
test.beforeEach(async ({ page }) => {
  page.setDefaultNavigationTimeout(CAMPAIGN_ACQUISITION_NAVIGATION_TIMEOUT_MS);
});

interface SeededAcquisitionCampaign {
  readonly campaignId: string;
  readonly dueRequestId: string;
  readonly duePartId: string;
}

async function waitForCampaignStoresReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const win = window as unknown as {
        __ZUSTAND_STORES__?: { campaign?: unknown };
      };
      return Boolean(win.__ZUSTAND_STORES__?.campaign);
    },
    undefined,
    { timeout: 15_000 },
  );
}

async function seedAcquisitionCampaign(
  page: Page,
): Promise<SeededAcquisitionCampaign> {
  await waitForCampaignStoresReady(page);

  return page.evaluate(() => {
    type StoreApi = {
      getState: () => Record<string, any>;
    };
    type ExposedStore = StoreApi | (() => StoreApi);
    const resolveStore = (store: ExposedStore): StoreApi =>
      typeof (store as StoreApi).getState === 'function'
        ? (store as StoreApi)
        : (store as () => StoreApi)();

    const campaignStore = resolveStore(
      (
        window as unknown as {
          __ZUSTAND_STORES__?: { campaign?: ExposedStore };
        }
      ).__ZUSTAND_STORES__?.campaign as ExposedStore,
    );
    const campaignState = campaignStore.getState();
    const campaignId = campaignState.createCampaign(
      'E2E Acquisition Company',
      'mercenary',
      {
        startingFunds: 1_500_000,
        useAcquisitionSystem: true,
        acquisitionTransitUnit: 'day',
      },
    );

    const currentDate = '3025-02-01T00:00:00.000Z';
    const dueRequestId = 'req-e2e-srm-ammo';
    const duePartId = 'srm-ammo';
    campaignState.updateCampaign({
      currentDate: new Date(currentDate),
      shoppingList: {
        items: [
          {
            id: dueRequestId,
            partId: duePartId,
            partName: 'SRM Ammo',
            quantity: 2,
            availability: 'C',
            isConsumable: true,
            status: 'in_transit',
            orderedDate: '3025-01-30T00:00:00.000Z',
            deliveryDate: currentDate,
            attempts: 1,
            lastAttemptDate: '3025-01-30T00:00:00.000Z',
          },
        ],
      },
      partsInventory: [],
    });

    return {
      campaignId,
      dueRequestId,
      duePartId,
    };
  });
}

/** Deliveries pile up, so the page keeps both lists closed. */
async function openDeliveries(page: Page): Promise<void> {
  await page.getByText(/^Delivered Orders \(/).click();
  await page.getByText(/^Delivery History \(/).click();
}

test.describe(
  'campaign acquisition browser proof',
  { tag: ['@subsystem:economy'] },
  () => {
    test(
      'adds, reloads, processes, and persists acquisition shopping-list delivery',
      { tag: ['@campaign', '@economy', '@strict'] },
      async ({ page }, testInfo) =>
        withBrowserDiagnostics(page, testInfo, async () => {
          await page.goto('/gameplay/campaigns');
          const seeded = await seedAcquisitionCampaign(page);

          // The seed writes the campaign store directly (no markDirty), so
          // no auto-save fires. Persist explicitly before the hard
          // navigation: the acquisitions page shell GETs the server copy on
          // mount, and an un-PUT-ed campaign 404s (console-error guard)
          // while in-flight equipment fetches abort (requestfailed noise).
          const seedSaved = page.waitForResponse(
            (response) =>
              response.request().method() === 'PUT' &&
              response.url().includes(`/api/campaigns/${seeded.campaignId}`) &&
              response.ok(),
            { timeout: 30_000 },
          );
          await page.evaluate(async () => {
            const stores = (
              window as unknown as {
                __ZUSTAND_STORES__?: {
                  campaignPersistence?: {
                    getState: () => {
                      saveCampaign: () => Promise<unknown>;
                    };
                  };
                };
              }
            ).__ZUSTAND_STORES__;
            await stores?.campaignPersistence?.getState().saveCampaign();
          });
          await seedSaved;

          await page.goto(
            `/gameplay/campaigns/${seeded.campaignId}/acquisitions`,
          );
          await expect(page.getByTestId('acquisitions-panel')).toBeVisible({
            timeout: 20_000,
          });
          // Acquisitions now lives inside the collapsed "Command" nav dropdown
          // (611daf06e); the closed summary is marked as current, and
          // the link only enters the accessibility tree once the group is open.
          await expect(
            page.getByTestId('campaign-nav-command-group'),
          ).toHaveAttribute('aria-current', 'true');
          await page.getByTestId('campaign-nav-command-group').click();
          await expect(
            page.getByRole('link', { name: 'Acquisitions' }),
          ).toHaveAttribute('aria-current', 'page');
          await expect(
            page.getByTestId(`acquisition-status-${seeded.dueRequestId}`),
          ).toContainText('in transit');
          await expect(
            page.getByTestId('acquisitions-transit-count'),
          ).toContainText('1');

          // The add rides the 2s debounced auto-save; both reloads below
          // refetch the server copy, so each mutation must be durably PUT
          // first (the same debounce-vs-hydration race fixed suite-wide on
          // 2026-08-21).
          const addSaved = page.waitForResponse(
            (response) =>
              response.request().method() === 'PUT' &&
              response.url().includes(`/api/campaigns/${seeded.campaignId}`) &&
              response.ok(),
            { timeout: 30_000 },
          );
          await page.getByTestId('acquisition-part-name').fill('PPC');
          await page.getByRole('option', { name: /^PPC/ }).click();
          await page.getByTestId('acquisition-quantity').fill('2');
          // The part's own rating: the player does not choose it.
          await expect(
            page.getByTestId('acquisition-availability'),
          ).toBeDisabled();
          await page.getByTestId('acquisition-add-request').click();
          const requestTestId = await page
            .getByTestId('acquisition-request-list')
            .locator('[data-testid^="acquisition-request-"]')
            .filter({
              has: page.getByRole('heading', { name: 'PPC', exact: true }),
            })
            .getAttribute('data-testid');
          if (!requestTestId) throw new Error('Created PPC request has no ID');
          const addedRequestId = requestTestId.slice(
            'acquisition-request-'.length,
          );

          await expect(
            page.getByTestId(`acquisition-request-${addedRequestId}`),
          ).toContainText('PPC');
          await expect(
            page.getByTestId(`acquisition-status-${addedRequestId}`),
          ).toContainText('pending');
          await expect(
            page.getByTestId('acquisitions-pending-count'),
          ).toContainText('1');

          await addSaved;
          await page.reload({ waitUntil: 'networkidle' });
          await waitForCampaignStoresReady(page);
          await expect(
            page.getByTestId(`acquisition-status-${seeded.dueRequestId}`),
          ).toContainText('in transit');
          await expect(
            page.getByTestId(`acquisition-status-${addedRequestId}`),
          ).toContainText('pending');

          const advanceSaved = page.waitForResponse(
            (response) =>
              response.request().method() === 'PUT' &&
              response.url().includes(`/api/campaigns/${seeded.campaignId}`) &&
              response.ok(),
            { timeout: 30_000 },
          );
          await page.getByTestId('acquisitions-advance-day').click();
          await openDeliveries(page);
          await expect(
            page.getByTestId(`acquisition-status-${seeded.dueRequestId}`),
          ).toContainText('delivered');
          await expect(
            page.getByTestId(`acquisition-inventory-${seeded.duePartId}`),
          ).toContainText('SRM Ammo');
          await expect(
            page.getByTestId(`acquisition-inventory-qty-${seeded.duePartId}`),
          ).toContainText('x2');
          await expect(
            page.getByTestId('acquisition-current-date'),
          ).toHaveAttribute('datetime', '3025-02-02');

          await advanceSaved;
          await page.reload({ waitUntil: 'networkidle' });
          await waitForCampaignStoresReady(page);
          await openDeliveries(page);
          await expect(
            page.getByTestId(`acquisition-status-${seeded.dueRequestId}`),
          ).toContainText('delivered');
          await expect(
            page.getByTestId(`acquisition-inventory-qty-${seeded.duePartId}`),
          ).toContainText('x2');

          await page
            .getByTestId(`acquisition-remove-${seeded.dueRequestId}`)
            .click();
          await expect(
            page.getByTestId(`acquisition-request-${seeded.dueRequestId}`),
          ).toHaveCount(0);
          await expect(
            page.getByTestId(`acquisition-inventory-qty-${seeded.duePartId}`),
          ).toContainText('x2');
        }),
    );
  },
);
