import type { Page } from '@playwright/test';

export async function waitForCampaignStoreExposure(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      Boolean(
        (
          window as unknown as {
            __ZUSTAND_STORES__?: { campaign?: unknown };
          }
        ).__ZUSTAND_STORES__?.campaign,
      ),
    undefined,
    { timeout: 15_000 },
  );
}

// A new campaign has no transactions, so the funds reversal needs a charge.
// The amount is a Money instance, built with the balance's own class.
export async function seedLedgerCharge(page: Page): Promise<void> {
  await waitForCampaignStoreExposure(page);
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

/**
 * Make this page a guest's, as a join leaves it: the campaign installed with a
 * guest session. Not through `updateCampaign`, which saves: a guest's save is
 * refused and taken back, so the page would stay the owner's. `staleName`
 * marks the browser's copy, to tell it from the server's record.
 */
export async function stampGuestCoopSession(
  page: Page,
  staleName?: string,
): Promise<void> {
  await waitForCampaignStoreExposure(page);
  await page.evaluate((name) => {
    type CampaignStoreApi = {
      getState: () => {
        getCampaign: () => Record<string, unknown> | null;
        switchCampaign: (campaign: Record<string, unknown>) => void;
      };
    };
    type ExposedCampaignStore = CampaignStoreApi | (() => CampaignStoreApi);

    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__?: {
          campaign?: ExposedCampaignStore;
        };
      }
    ).__ZUSTAND_STORES__;

    if (!stores?.campaign) {
      throw new Error('Campaign store not exposed');
    }

    const exposed = stores.campaign;
    const store = 'getState' in exposed ? exposed : exposed();
    const state = store.getState();
    const campaign = state.getCampaign();
    if (!campaign) {
      throw new Error('Campaign not loaded');
    }
    state.switchCampaign({
      ...campaign,
      ...(name && { name }),
      coopSession: {
        mode: 'guest',
        roomCode: 'GUESTGM',
        hostMatchId: 'match-gm-ledger-host',
      },
    });
  }, staleName);

  await page.waitForFunction(() => {
    const raw = localStorage.getItem('campaign-store');
    if (!raw) return false;
    const persisted = JSON.parse(raw) as {
      state?: { campaign?: { coopSession?: { mode?: unknown } } };
    };
    return persisted.state?.campaign?.coopSession?.mode === 'guest';
  });
}
