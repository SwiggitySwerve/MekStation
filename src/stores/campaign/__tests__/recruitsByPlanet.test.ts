/**
 * Limiting recruits by population must not make creating a campaign need the
 * star map, and a day on a recorded system must fetch it. These run in order:
 * the last one loads the map.
 */
import { initializePersonnelMarket } from '@/lib/campaign/markets/personnelMarket';
import { isStarMapLoaded } from '@/lib/starmap/starMap';
import { createCampaign } from '@/types/campaign/Campaign';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';

import { createCampaignStore } from '../useCampaignStore';
import { daysNeedStarMap } from '../withStarMap';

const options = {
  personnelMarketStyle: PersonnelMarketStyle.MEKHQ,
  populationLimitsRecruits: true,
};

it('opens a market for a company with no recorded system without the map', () => {
  const campaign = createCampaign('Gray Dawn', 'mercenary', options);
  const opened = initializePersonnelMarket(campaign);
  expect(opened.personnelMarket?.length).toBeGreaterThan(0);
  expect(isStarMapLoaded()).toBe(false);
});

it('needs the map only with the option and a recorded system', () => {
  const campaign = createCampaign('Gray Dawn', 'mercenary');
  const day = new Date('3025-01-02T00:00:00.000Z');
  const needs = (on: boolean, currentSystemId?: string) =>
    daysNeedStarMap(
      {
        ...campaign,
        currentSystemId,
        options: { ...campaign.options, populationLimitsRecruits: on },
      },
      [day],
    );
  expect(needs(true, 'brim')).toBe(true);
  expect(needs(true)).toBe(false);
  expect(needs(false, 'brim')).toBe(false);
});

it('fetches the map for a day on Brim', async () => {
  const store = createCampaignStore();
  const campaign = createCampaign('Gray Dawn', 'mercenary', options);
  store.setState({
    campaign: {
      ...campaign,
      currentDate: new Date('3025-01-02T00:00:00.000Z'),
      currentSystemId: 'brim',
    } as never,
  });
  expect(isStarMapLoaded()).toBe(false);
  expect(await store.getState().advanceDay()).not.toBeNull();
  expect(isStarMapLoaded()).toBe(true);
});
