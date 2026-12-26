/** A day that brings new offers first reads how strong the company is. */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { fullJourneyPay } from '@/lib/campaign/contracts/journeyPay';
import { loadStarMap } from '@/lib/starmap/starMap';

import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { createCampaignStore } from '../useCampaignStore';

const fetchBefore = global.fetch;
afterEach(() => {
  global.fetch = fetchBefore;
});

it("pays journeys by the company's Battle Value from the first offers on", async () => {
  await loadStarMap();
  const store = createCampaignStore();
  store.getState().createCampaign('Movers', 'mercenary');
  const campaign = store.getState().campaign!;
  const forces = store.getState().getForcesStore()!.getState();
  forces.updateForce(campaign.rootForceId, { unitIds: ['one'] });
  store.setState({
    campaign: {
      ...campaign,
      currentDate: new Date('3025-02-01T00:00:00.000Z'),
      options: { ...campaign.options, realJourneyCosts: true },
      forces: new Map(forces.getAllForces().map((force) => [force.id, force])),
    },
  });
  useCampaignRosterStore.setState({
    campaignId: campaign.id,
    pilots: [],
    units: [
      { unitId: 'one', unitRef: 'huge' } as unknown as IRosterUnitProjection,
    ],
  });
  const read = jest.fn();
  global.fetch = (async (url: string) => {
    read(url);
    return {
      ok: true,
      json: async () => ({ success: true, data: [{ id: 'huge', bv: 45_000 }] }),
    };
  }) as unknown as typeof fetch;

  await store.getState().advanceDay();

  expect(read).toHaveBeenCalledWith('/api/units?includeBV=true');
  const after = store.getState().campaign as ICampaignWithCommand;
  const offers = after.contractMarket!.offers;
  expect(offers.some(({ terms }) => terms!.journeyPay! > 0)).toBe(true);
  for (const offer of offers) {
    // Scale 3; the pay of a jump is the same for every offer.
    expect(offer.terms!.journeyPay! % 1_500_000).toBe(0);
    expect(offer.terms!.journeyPay).toBe(fullJourneyPay(after, offer));
  }
});
