/**
 * W6 Group 4 — Contract Market subsystem write-flow validation
 *
 * Drives the accept flow at /gameplay/campaigns/[id]/contract-market over
 * the page's own deterministic auto-seed (`generateAtBContracts` on first
 * open; manual seeding is impossible for this surface — offers carry live
 * `Money` instances). Renders the grid (the original render assertion),
 * accepts the first offer, and hard-asserts the observable effects of
 * `campaignCommandActions.acceptContractOffer`:
 *   - the contract lands in `campaign.missions` with status `Active`
 *     (`acceptContract` semantics — the status transition, read via a
 *     read-only page evaluate because `missions` is a Map and does not
 *     survive JSON serialization)
 *   - the accepted offer leaves the market pool (store) and its card
 *     leaves the grid (UI feedback)
 *
 * A second test bargains for more pay, rents guards for the running contract
 * and ends it early; each step is read from the server and after a reload.
 */

import { test, expect } from '@playwright/test';

import {
  createTestCampaign,
  deleteCampaign,
  savedCampaign,
} from './fixtures/campaign';
import { gotoWithRetry } from './helpers/navigation';
import { placeOffers } from './helpers/offerPlace';

test.setTimeout(120_000);

/**
 * Read-only snapshot of the contract surfaces this spec asserts on.
 * `missions` is a Map in the store — serialize what we need by hand.
 */
async function readContractState(
  page: import('@playwright/test').Page,
  offerId: string,
): Promise<{
  missionStatus: string | null;
  offerIds: readonly string[];
}> {
  return page.evaluate((id) => {
    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__?: {
          campaign?: {
            getState: () => {
              campaign: {
                missions: Map<string, { status: string }>;
                contractMarket?: { offers: ReadonlyArray<{ id: string }> };
              } | null;
            };
          };
        };
      }
    ).__ZUSTAND_STORES__;
    const campaign = stores?.campaign?.getState().campaign;
    if (!campaign) return { missionStatus: null, offerIds: [] };
    return {
      missionStatus: campaign.missions.get(id)?.status ?? null,
      offerIds: (campaign.contractMarket?.offers ?? []).map(
        (offer) => offer.id,
      ),
    };
  }, offerId);
}

interface SavedMission {
  readonly status: string;
  readonly paymentTerms: { readonly basePayment: number };
  readonly terms: { readonly fullPay: number };
}

/**
 * Offers are rolled, and an employer may hold any term as non-negotiable. This
 * puts every offer on the same middle steps with nothing held back, and has
 * guards for rent, which a new campaign does not.
 */
async function setUpBargaining(
  page: import('@playwright/test').Page,
): Promise<void> {
  await page.evaluate(() => {
    type Offer = { readonly terms?: object };
    const store = (
      window as unknown as {
        __ZUSTAND_STORES__: {
          campaign: {
            getState: () => {
              campaign: {
                options: object;
                contractMarket: { offers: readonly Offer[] };
              };
              updateCampaign: (change: object) => void;
            };
          };
        };
      }
    ).__ZUSTAND_STORES__.campaign.getState();
    const steps = { pay: 7, support: 5, transport: 7, salvage: 7, command: 8 };
    const market = store.campaign.contractMarket;
    store.updateCampaign({
      options: { ...store.campaign.options, rentedGuardPrice: 75_000 },
      contractMarket: {
        ...market,
        offers: market.offers.map((offer) =>
          offer.terms
            ? {
                ...offer,
                terms: {
                  ...offer.terms,
                  offered: steps,
                  agreed: steps,
                  locked: [],
                },
              }
            : offer,
        ),
      },
    });
  });
}

test.describe(
  'Wave 6.1.C — Contract Market subsystem',
  { tag: ['@subsystem:economy'] },
  () => {
    test('accept flow activates the contract and removes the offer', async ({
      page,
    }) => {
      await page.goto('/gameplay/campaigns');
      await page.waitForLoadState('domcontentloaded');

      const campaignId = await createTestCampaign(page, {
        name: 'Subsystem Contracts',
      });

      try {
        await gotoWithRetry(
          page,
          `/gameplay/campaigns/${campaignId}/contract-market`,
        );

        const grid = page.getByTestId('contract-market-grid');
        await expect(
          grid,
          'contract market grid SHALL render with auto-seeded offers',
        ).toBeVisible({ timeout: 10_000 });

        const firstCard = page.locator('[data-testid^="offer-card-"]').first();
        await expect(firstCard, 'an offer card SHALL render').toBeVisible();
        const cardTestId = await firstCard.getAttribute('data-testid');
        const offerId = cardTestId!.replace('offer-card-', '');

        const before = await readContractState(page, offerId);
        expect(
          before.offerIds,
          'the offer SHALL be on the market before accept',
        ).toContain(offerId);
        expect(
          before.missionStatus,
          'the contract SHALL NOT be a mission before accept',
        ).toBeNull();

        await page.getByTestId(`offer-accept-${offerId}`).click();

        // UI feedback: the accepted offer's card leaves the grid.
        await expect(
          page.getByTestId(`offer-card-${offerId}`),
          'the accepted offer card SHALL leave the grid',
        ).toBeHidden({ timeout: 10_000 });

        const after = await readContractState(page, offerId);
        expect(
          after.missionStatus,
          'the accepted contract SHALL transition to Active',
        ).toBe('Active');
        expect(
          after.offerIds,
          'the accepted offer SHALL leave the market pool',
        ).not.toContain(offerId);
      } finally {
        await deleteCampaign(page, campaignId);
      }
    });

    test('bargained pay, a paid rental and an early end all survive a reload', async ({
      page,
    }) => {
      await page.goto('/gameplay/campaigns');
      const id = await createTestCampaign(page, {
        name: 'Hard Bargain',
        cBills: 5_000_000,
        persist: true,
      });
      await gotoWithRetry(page, `/gameplay/campaigns/${id}/contract-market`);
      const card = page
        .locator('[data-testid^="offer-card-"]')
        .filter({ has: page.getByRole('button', { name: 'Negotiate' }) })
        .first();
      await expect(card).toBeVisible();
      await setUpBargaining(page);
      await placeOffers(page);
      const offerId = (await card.getAttribute('data-testid'))!.replace(
        'offer-card-',
        '',
      );
      await card.getByRole('button', { name: 'Negotiate' }).click();
      const dialog = page.getByRole('dialog', { name: 'Negotiate Terms' });
      const pay = dialog.getByTestId('term-pay');
      await expect(pay).toHaveText('100%');
      const giveSalvage = dialog.getByRole('button', { name: 'Lower Salvage' });
      await giveSalvage.click();
      await giveSalvage.click();
      await dialog.getByRole('button', { name: 'Raise Pay' }).click();
      await expect(pay).toHaveText('110%');
      await dialog.getByRole('button', { name: 'Agree to Terms' }).click();
      await expect(dialog).toHaveCount(0);
      await page.getByTestId(`offer-accept-${offerId}`).click();
      await expect(page.getByTestId(`offer-card-${offerId}`)).toBeHidden();

      const missionOnServer = async () =>
        new Map(
          (await savedCampaign(page, id)).missions as [string, SavedMission][],
        ).get(offerId);
      const statusOnServer = async () => (await missionOnServer())?.status;
      await expect.poll(statusOnServer).toBe('Active');
      const signed = (await missionOnServer())!;
      expect(signed.paymentTerms.basePayment).toBeCloseTo(
        signed.terms.fullPay * 1.1,
      );

      await page.goto(`/gameplay/campaigns/${id}/missions`);
      const mission = page.getByTestId(`mission-card-${offerId}`);
      const before = (await savedCampaign(page, id)).finances.balance;
      await page.getByTestId(`contract-rent-${offerId}`).click();
      const rent = page.getByRole('dialog', { name: 'Rent Facilities' });
      await rent.getByRole('button', { name: 'More: Guard Detail' }).click();
      const due = Number(
        (await rent.getByText('Due now, then each month:').innerText()).replace(
          /\D/g,
          '',
        ),
      );
      expect(due).toBeGreaterThan(0);
      await rent.getByRole('button', { name: 'Rent', exact: true }).click();
      await expect(rent).toHaveCount(0);
      await expect
        .poll(async () => (await savedCampaign(page, id)).finances.balance)
        .toBe(before - due);

      await page.reload();
      await page.getByTestId(`contract-rent-${offerId}`).click();
      await expect(rent).toContainText('1 rented now');
      await rent.getByRole('button', { name: 'Cancel' }).click();
      await page.getByTestId(`contract-end-${offerId}`).click();
      await page.getByTestId('contract-end-confirm').click();
      await expect.poll(statusOnServer).toBe('Breach');

      await page.reload();
      await expect(mission).toContainText('Breach');
      await expect(page.getByTestId(`contract-end-${offerId}`)).toHaveCount(0);
      await expect(page.getByTestId(`contract-rent-${offerId}`)).toHaveCount(0);
      expect((await savedCampaign(page, id)).finances.balance).toBe(
        before - due,
      );
    });
  },
);
