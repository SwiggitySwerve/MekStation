/**
 * The day that draws new contract offers needs the star map. Nothing here
 * loads it first: the store has to.
 */
import { isStarMapLoaded, starMap } from '@/lib/starmap/starMap';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

import { useCampaignStore as getCampaignStore } from '../useCampaignStore';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

it('loads the map before a run whose last day is the monthly contract refresh', async () => {
  getSQLiteService({ path: ':memory:' }).initialize();
  const store = getCampaignStore();
  store.getState().createCampaign('Offers Co.', 'mercenary');
  const campaign = store.getState().campaign;
  if (!campaign) throw new Error('expected a campaign in the store');
  store.setState({
    campaign: {
      ...campaign,
      currentDate: new Date('3025-06-29T00:00:00Z'),
      options: {
        ...campaign.options,
        contractMarketMethod: 'atb_monthly',
        planetAffectsParts: false,
      },
    },
  });
  const { registerBuiltinProcessors } =
    await import('@/lib/campaign/processors');
  const { campaignDayStores } = await import('../campaignDayStores');
  registerBuiltinProcessors(campaignDayStores);

  expect(isStarMapLoaded()).toBe(false);
  expect(await store.getState().advanceDays(3)).toHaveLength(3);

  const { contractMarket } = store.getState().campaign as unknown as {
    contractMarket: { offers: readonly { systemId: string }[] };
  };
  expect(contractMarket.offers.length).toBeGreaterThan(0);
  for (const { systemId } of contractMarket.offers) {
    expect(starMap().resolveId(systemId)).toBeDefined();
  }
});
