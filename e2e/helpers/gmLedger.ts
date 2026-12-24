import type { Page } from '@playwright/test';

// A new campaign has no transactions, so the funds reversal needs a charge.
// The amount is a Money instance, built with the balance's own class.
export async function seedLedgerCharge(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      Boolean(
        (window as unknown as { __ZUSTAND_STORES__?: { campaign?: unknown } })
          .__ZUSTAND_STORES__?.campaign,
      ),
    undefined,
    { timeout: 15_000 },
  );
  await page.evaluate(() => {
    type Money = { constructor: new (amount: number) => unknown };
    type CampaignStoreApi = {
      getState: () => {
        getCampaign: () => { finances: { balance: Money } };
        updateCampaign: (updates: Record<string, unknown>) => void;
      };
    };
    const exposed = (
      window as unknown as {
        __ZUSTAND_STORES__: {
          campaign: CampaignStoreApi | (() => CampaignStoreApi);
        };
      }
    ).__ZUSTAND_STORES__.campaign;
    const store = 'getState' in exposed ? exposed : exposed();
    const { finances } = store.getState().getCampaign();
    const MoneyClass = finances.balance.constructor;
    store.getState().updateCampaign({
      finances: {
        ...finances,
        transactions: [
          // Pays for the charge: a save must add up to its balance.
          {
            id: 'tx-income',
            type: 'income',
            amount: new MoneyClass(2_500),
            date: new Date('3025-01-01T00:00:00.000Z'),
            description: 'Table gift',
          },
          {
            id: 'tx-charge',
            type: 'part_purchase',
            amount: new MoneyClass(2_500),
            date: new Date('3025-01-01T00:00:00.000Z'),
            description: 'Merchant parts charge',
          },
        ],
      },
    });
  });
}
