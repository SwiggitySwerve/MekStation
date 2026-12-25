import type { Page } from '@playwright/test';

/**
 * Puts every contract offer of the open campaign in one system. A contract has
 * battles, pay and rentals only while the company is at its system, and a new
 * company is on Terra: a test about those has its offers there instead of
 * wherever the dice put them.
 */
export async function placeOffers(
  page: Page,
  systemId = 'Terra',
): Promise<void> {
  await page.evaluate((place) => {
    interface Campaign {
      readonly contractMarket: { readonly offers: readonly object[] };
    }
    const store = (
      window as unknown as {
        __ZUSTAND_STORES__: {
          campaign: {
            getState: () => {
              campaign: Campaign;
              updateCampaign: (changes: Partial<Campaign>) => unknown;
            };
          };
        };
      }
    ).__ZUSTAND_STORES__.campaign.getState();
    const market = store.campaign.contractMarket;
    store.updateCampaign({
      contractMarket: {
        ...market,
        offers: market.offers.map((offer) => ({ ...offer, systemId: place })),
      },
    });
  }, systemId);
}
