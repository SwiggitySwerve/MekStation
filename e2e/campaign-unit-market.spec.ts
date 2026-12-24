/**
 * Buy a unit on the Unit Market, find it after a reload, sell it again, and
 * find it gone after another reload: the server has to accept both changes.
 * A unit that takes days to arrive is on its way until its day.
 *
 * @tags @campaign @economy
 */
import { expect, test, type Page } from '@playwright/test';

import { createTestCampaign, saveCampaignInContext } from './fixtures/campaign';

/** A first of the month passes, so the market has offers. */
async function openMarket(page: Page, instant = true): Promise<void> {
  await page.evaluate(async (instantUnitMarketDelivery) => {
    type StoreApi = { getState: () => Record<string, any> };
    const exposed = (
      window as unknown as {
        __ZUSTAND_STORES__: { campaign: StoreApi | (() => StoreApi) };
      }
    ).__ZUSTAND_STORES__.campaign;
    const store = 'getState' in exposed ? exposed : exposed();
    for (let seed = 1; seed < 30; seed++) {
      const { campaign, updateCampaign } = store.getState();
      await updateCampaign({
        rngSeed: seed,
        currentDate: new Date('3025-01-01T00:00:00.000Z'),
        options: {
          ...campaign.options,
          unitMarketMethod: 'atb_monthly',
          instantUnitMarketDelivery,
          acquisitionTransitUnit: 'day',
        },
      });
      await store.getState().advanceDay();
      if (store.getState().campaign.unitMarket?.length) return;
    }
    throw new Error('No month brought an offer.');
  }, instant);
}

/** The page shows a trade before the server has it, so wait for its save. */
async function tradeSaved(
  page: Page,
  id: string,
  click: () => Promise<void>,
): Promise<void> {
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      response.url().includes(`/api/campaigns/${id}`) &&
      response.status() === 200,
  );
  await click();
  await saved;
}

test('a bought unit survives a reload, and so does its sale', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto('/gameplay/campaigns');
  const id = await createTestCampaign(page, {
    name: 'Unit Traders',
    cBills: 30_000_000,
    persist: true,
  });
  await openMarket(page);
  await saveCampaignInContext(page);

  const market = `/gameplay/campaigns/${id}/unit-market`;
  await page.goto(market);
  await expect(page.getByText('No Units')).toBeVisible();
  const offer = page.locator('[data-testid^="unit-offer-"]').first();
  const name = await offer.getByRole('heading').innerText();
  const testId = (await offer.getAttribute('data-testid'))!;
  await tradeSaved(page, id, () =>
    offer.getByRole('button', { name: 'Buy' }).click(),
  );
  const owned = page.getByTestId(
    testId.replace('unit-offer-', 'owned-unit-bought-'),
  );
  await expect(owned).toContainText(name);
  await expect(page.getByTestId(testId)).toHaveCount(0);

  await page.reload();
  await expect(owned).toContainText(name);
  await owned.getByRole('button', { name: 'Get Price' }).click();
  await tradeSaved(page, id, () =>
    owned.getByRole('button', { name: /^Sell For/ }).click(),
  );
  await expect(page.getByText('No Units')).toBeVisible();

  await page.reload();
  await expect(page.getByText('No Units')).toBeVisible();
  await page.goto(`/gameplay/campaigns/${id}/finances`);
  await expect(page.getByText(`Purchased ${name}`).first()).toBeVisible();
  await expect(page.getByText(`Sold ${name}`).first()).toBeVisible();
});

test('a bought unit on its way arrives after a reload', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/gameplay/campaigns');
  const id = await createTestCampaign(page, {
    name: 'Unit Importers',
    cBills: 30_000_000,
    persist: true,
  });
  await openMarket(page, false);
  await saveCampaignInContext(page);
  await page.goto(`/gameplay/campaigns/${id}/unit-market`);
  const offer = page
    .locator('[data-testid^="unit-offer-"]')
    .filter({ hasText: 'Arrives:' })
    .first();
  const name = await offer.getByRole('heading').innerText();
  const testId = (await offer.getAttribute('data-testid'))!;
  await tradeSaved(page, id, () =>
    offer.getByRole('button', { name: 'Buy' }).click(),
  );
  const coming = page.getByTestId(
    testId.replace('unit-offer-', 'unit-delivery-bought-'),
  );
  const owned = page.getByTestId(
    testId.replace('unit-offer-', 'owned-unit-bought-'),
  );
  await page.reload();
  await expect(coming).toContainText(name);
  await expect(owned).toHaveCount(0);

  await page.evaluate(async () => {
    type StoreApi = { getState: () => Record<string, any> };
    const exposed = (
      window as unknown as {
        __ZUSTAND_STORES__: { campaign: StoreApi | (() => StoreApi) };
      }
    ).__ZUSTAND_STORES__.campaign;
    const store = 'getState' in exposed ? exposed : exposed();
    for (let day = 0; day < 8; day++) {
      if (!store.getState().campaign.unitDeliveries.length) return;
      await store.getState().advanceDay();
    }
  });
  await expect(owned).toContainText(name);
  await expect(coming).toHaveCount(0);
  await page.reload();
  await expect(owned).toContainText(name);
  await expect(coming).toHaveCount(0);
});
