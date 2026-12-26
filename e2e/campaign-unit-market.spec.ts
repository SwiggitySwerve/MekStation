/**
 * Buy a unit on the Unit Market, find it after a reload, sell it again, and
 * find it gone after another reload: the server has to accept both changes.
 * A unit that takes days to arrive is on its way until its day. On the Solo desk
 * the server sells the unit, and the days of an order bring it.
 *
 * @tags @campaign @economy
 */
import { expect, test, type Page } from '@playwright/test';

import { createTestCampaign, saveCampaignInContext } from './fixtures/campaign';
import { shownDate } from './helpers/shownDate';
import {
  after,
  command,
  createCompany,
  summary,
  type IDesk,
} from './helpers/soloCampaign';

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
    .filter({ hasText: 'Arrives' })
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

/** Give the longest order that still ends by `until`; without a day, the longest. */
async function passDays(
  page: Page,
  desk: IDesk,
  until?: string,
): Promise<IDesk> {
  const order = desk
    .recovery!.filter(
      ({ blocked, days, endsOn }) =>
        !blocked && days > 0 && (!until || endsOn.slice(0, 10) <= until),
    )
    .sort((a, b) => b.days - a.days || a.cost - b.cost)[0];
  expect(order, 'an order that lets days pass').toBeDefined();
  const panel = summary(page, 'Between Missions');
  await panel.getByTestId('recovery-choice').selectOption(order.id);
  return (
    await after(page, 'Recover', () =>
      panel.getByTestId('confirm-recovery').click(),
    )
  ).desk;
}

test('a unit bought on the Solo desk is paid once, arrives and takes a pilot', async ({
  page,
}) => {
  test.setTimeout(180_000);
  // A delivery takes months. With turnover the reserve pilot could leave first.
  let desk = await createCompany(page, 'casual');
  const index = await page.request.get('/data/units/battlemechs/index.json');
  const { units } = (await index.json()) as { units: { id: string }[] };
  const mechs = new Set(units.map(({ id }) => id));
  // The dice choose the offers. Take a 'Mech, which the reserve pilot can drive,
  // that the company can pay, but not from the black market, where the seller
  // may cheat. A new month brings new offers.
  const affordable = () =>
    desk
      .unitMarket!.offers.filter(
        ({ unitId, marketType }) =>
          mechs.has(unitId) && marketType !== 'black_market',
      )
      .map((one) => ({
        ...one,
        price: Math.round((one.baseCost * one.pricePercent) / 100),
      }))
      .filter(({ price }) => price <= desk.balance)
      .sort((a, b) => a.price - b.price)[0];
  for (let orders = 0; orders < 20 && !affordable(); orders++)
    desk = await passDays(page, desk);
  const offer = affordable();
  expect(offer, 'an offer the company can pay').toBeDefined();
  const cost = `${offer.price.toLocaleString('en-US')} C-bills`;

  const market = page.getByTestId('solo-unit-market');
  await market.getByText(/^Units For Sale/).click();
  const row = market.getByTestId(`unit-offer-${offer.id}`);
  await expect(row).toContainText(offer.unitName);
  await expect(row).toContainText(cost);
  const { desk: bought } = await after(page, 'Buy', () =>
    row.getByRole('button', { name: 'Buy' }).click(),
  );
  expect(bought.balance).toBe(desk.balance - offer.price);
  expect(bought.transactions).toHaveLength(desk.transactions.length + 1);
  await expect(market.getByRole('status')).toContainText(`${cost} paid.`);
  await expect(row).toHaveCount(0);

  // A fresh load has the same purchase: one payment, and the unit once.
  const { desk: fresh } = await after(page, 'Desk', () => page.reload());
  expect(fresh).toEqual(bought);
  const known = new Set(desk.units.map(({ unit }) => unit.unitId));
  const joined = (at: IDesk) =>
    at.units.filter(({ unit }) => !known.has(unit.unitId));
  const coming = fresh.unitMarket!.onTheWay;
  expect(coming.length + joined(fresh).length).toBe(1);
  let current = fresh;
  if (coming.length) {
    const { unitId, arrivesOn } = coming[0];
    const delivery = market.getByTestId(`unit-delivery-${unitId}`);
    await expect(delivery).toContainText(offer.unitName);
    await expect(delivery).toContainText(shownDate(arrivesOn));
    for (let orders = 0; orders < 60 && !joined(current).length; orders++) {
      expect(current.currentDate.slice(0, 10) < arrivesOn).toBe(true);
      current = await passDays(page, current, arrivesOn);
    }
    expect(current.currentDate.slice(0, 10)).toBe(arrivesOn);
    await expect(delivery).toHaveCount(0);
  }
  expect(joined(current)).toHaveLength(1);
  const { unitId, unitName } = joined(current)[0].unit;
  await expect(summary(page, 'Roster and Readiness')).toContainText(unitName);

  const reserve = current.pilots.find((one) => !one.assignedUnitId)!;
  const seat = summary(page, 'Pilot Assignment');
  await seat
    .getByRole('combobox', { name: 'Unit', exact: true })
    .selectOption(unitId);
  await seat
    .getByRole('combobox', { name: 'Available Pilot' })
    .selectOption(reserve.pilotId);
  const { desk: manned } = await command(page, 'AssignPilot', 'Assign Pilot');
  expect(
    manned.units.find(({ unit }) => unit.unitId === unitId)?.unit.pilotId,
  ).toBe(reserve.pilotId);
});
