/**
 * A co-op host who learns of an owed day from a refused one finishes it
 * without an Advance Day before it (finishIfOwed), so finishing it has to
 * fetch the star map for everything a day can need it for. Nothing here loads
 * the map first.
 */
import { isStarMapLoaded } from '@/lib/starmap/starMap';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { FactionStandingLevel } from '@/types/campaign/factionStanding/IFactionStanding';

import { finishOwedDays } from '../owedDayCommit';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from '../useCampaignStore';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const FIRST = '3025-02-01T00:00:00.000Z';

/** The housing bill of an owed first of the month, on friendly New Avalon. */
async function owedHousingBill(): Promise<number | undefined> {
  const store = getCampaignStore();
  store.getState().createCampaign('Owed Co.', 'mercenary');
  const { campaign } = store.getState();
  if (!campaign) throw new Error('expected a campaign in the store');
  store.setState({
    campaign: {
      ...campaign,
      currentDate: new Date('3025-02-02T00:00:00.000Z'),
      owedDayWork: [FIRST],
      currentSystemId: 'new-avalon',
      factionStandings: {
        davion: {
          factionId: 'davion',
          regard: 55,
          level: FactionStandingLevel.LEVEL_4,
          accoladeLevel: 0,
          censureLevel: 0,
          history: [],
        },
      },
      options: {
        ...campaign.options,
        useRoleBasedSalaries: true,
        payForFood: true,
        payForHousing: true,
        trackFactionStanding: true,
        standingChangesHousing: true,
        // Nothing else may ask for the map.
        contractMarketMethod: 'none',
        unitMarketMethod: 'none',
        usePlanetaryCostReductions: false,
        planetAffectsParts: false,
      },
    },
  });
  const roster = useCampaignRosterStore.getState();
  roster.reset();
  roster.initRoster(campaign.id);
  roster.addPilot({
    pilotId: 'pilot-mira',
    pilotName: 'Mira Holt',
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    hireDate: new Date('3024-01-01T00:00:00.000Z'),
  });
  const live = store.getState().campaign;
  if (!live) throw new Error('expected a campaign in the store');
  await finishOwedDays(store.setState, store.getState, live);
  const done = store.getState().campaign;
  expect(done?.owedDayWork ?? []).toEqual([]);
  return done?.finances.transactions.find(
    ({ type }) => type === TransactionType.FoodAndHousing,
  )?.amount.amount;
}

it('charges the same housing for an owed day whether the map was there or not', async () => {
  getSQLiteService({ path: ':memory:' }).initialize();
  const { registerBuiltinProcessors } =
    await import('@/lib/campaign/processors');
  const { campaignDayStores } = await import('../campaignDayStores');
  registerBuiltinProcessors(campaignDayStores);

  expect(isStarMapLoaded()).toBe(false);
  const withoutMap = await owedHousingBill();
  expect(isStarMapLoaded()).toBe(true);
  // 552 C-bills a month, and a quarter less for a welcome guest.
  expect(withoutMap).toBe(414);
  expect(await owedHousingBill()).toBe(withoutMap);
});
