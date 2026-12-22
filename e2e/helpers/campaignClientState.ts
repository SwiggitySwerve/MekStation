import type { Page } from '@playwright/test';

/**
 * Leaves the browser with no copy of the loaded campaign, in memory or in
 * storage, so whatever a later page shows can only have come from the server.
 *
 * Clearing on a campaign route proves nothing: that page sees the empty store,
 * reloads the campaign from the server within milliseconds and saves it to
 * storage again. So this first moves to the campaign list, which loads no
 * campaign into the store.
 */
export async function clearLiveCampaignClientState(page: Page): Promise<void> {
  await page.goto('/gameplay/campaigns', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => {
      const stores = (
        window as unknown as {
          __ZUSTAND_STORES__?: {
            campaign?: unknown;
            campaignRoster?: unknown;
          };
        }
      ).__ZUSTAND_STORES__;
      return Boolean(stores?.campaign && stores.campaignRoster);
    },
    undefined,
    { timeout: 15_000 },
  );

  // One evaluate, so nothing can run between the clear and the checks.
  await page.evaluate(() => {
    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__: {
          campaign: {
            getState: () => { campaign: unknown };
            setState: (state: Record<string, unknown>) => void;
          };
          campaignRoster: { getState: () => { reset: () => void } };
        };
      }
    ).__ZUSTAND_STORES__;

    stores.campaign.setState({
      campaign: null,
      forcesStore: null,
      missionsStore: null,
      pendingBattleOutcomes: [],
      processedBattleIds: [],
      reviewedBattleIds: {},
      outcomeApplyErrors: {},
      activityLog: [],
    });
    stores.campaignRoster.getState().reset();

    if (stores.campaign.getState().campaign !== null) {
      throw new Error('The campaign is still in the store after the clear');
    }
    // A missing key fails too: it would mean this check reads the wrong one.
    const saved = JSON.parse(
      window.localStorage.getItem('campaign-store') ?? 'null',
    ) as { state?: { campaign?: unknown } } | null;
    if (saved?.state?.campaign !== null) {
      throw new Error('The campaign is still in storage after the clear');
    }
  });
}
