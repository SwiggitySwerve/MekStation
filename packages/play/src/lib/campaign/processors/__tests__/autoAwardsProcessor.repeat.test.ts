/**
 * Repeat grants keep one entry per award.
 *
 * A pilot holds at most one `IPilotAward` per `awardId`: a repeat grant of
 * a stackable award increments `timesEarned` and keeps the first `earnedAt`
 * and context. The award UI keys awards by `awardId`, so a second entry
 * would hide the first.
 *
 * No catalog award is stackable today, so this suite marks `first-blood`
 * stackable through the catalog module the engine reads.
 */

import type { IAward } from '@/types/award/AwardInterfaces';
import type { ICampaign } from '@/types/campaign/Campaign';

import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { createDefaultAutoAwardConfig } from '@/types/campaign/awards/autoAwardTypes';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { Money } from '@/types/campaign/Money';
import { PilotStatus, PilotType } from '@/types/pilot/PilotInterfaces';

import { createAutoAwardsProcessor } from '../autoAwardsProcessor';

const autoAwardsProcessor = createAutoAwardsProcessor(campaignDayStores);

jest.mock('@/types/award/AwardCatalog', () => {
  const actual = jest.requireActual<
    typeof import('@/types/award/AwardCatalog')
  >('@/types/award/AwardCatalog');
  return {
    ...actual,
    getAutoGrantableAwards: (): IAward[] =>
      actual.getAutoGrantableAwards().map((award) =>
        award.id === 'first-blood'
          ? {
              ...award,
              autoGrantCriteria: {
                ...award.autoGrantCriteria!,
                stackable: true,
              },
            }
          : award,
      ),
  };
});

const PILOT_ID = 'pilot-001';
const FIRST_OF_JULY = new Date('3025-07-01T00:00:00Z');
const FIRST_GRANT = {
  awardId: 'first-blood',
  earnedAt: '3025-06-01T00:00:00.000Z',
  context: { campaignId: 'campaign-test' },
  timesEarned: 1,
};

const campaign = (): ICampaign => ({
  id: 'campaign-test',
  name: 'Test Campaign',
  currentDate: FIRST_OF_JULY,
  factionId: 'mercenary',
  forces: new Map(),
  rootForceId: 'root',
  missions: new Map(),
  finances: { transactions: [], balance: new Money(0) },
  factionStandings: {},
  options: {
    ...createDefaultCampaignOptions(),
    autoAwardConfig: createDefaultAutoAwardConfig(),
  },
  campaignType: CampaignType.MERCENARY,
  createdAt: '3020-01-01T00:00:00Z',
  updatedAt: '3025-06-15T00:00:00Z',
  unitCombatStates: {},
});

beforeEach(() => {
  useCampaignRosterStore.setState({
    campaignId: 'campaign-test',
    pilots: [
      {
        pilotId: PILOT_ID,
        pilotName: 'Test Pilot',
        status: CampaignPilotStatus.Active,
        wounds: 0,
        recoveryTime: 0,
        xp: 0,
        campaignXpEarned: 0,
        campaignKills: 10,
        campaignMissions: 0,
        hireDate: new Date('3020-01-01'),
        primaryRole: CampaignPersonnelRole.PILOT,
        rankIndex: 0,
      },
    ],
    units: [],
    missions: [],
    activeMissionId: null,
    missionCount: 0,
  });
  usePilotStore.setState({
    pilots: [
      {
        id: PILOT_ID,
        name: 'Test Pilot',
        type: PilotType.Persistent,
        status: PilotStatus.Active,
        skills: { gunnery: 4, piloting: 5 },
        wounds: 0,
        abilities: [],
        awards: [FIRST_GRANT],
        createdAt: '3020-01-01T00:00:00Z',
        updatedAt: '3025-06-15T00:00:00Z',
      },
    ],
  });
});

afterEach(() => {
  usePilotStore.setState({ pilots: [] });
  useCampaignRosterStore.setState({ campaignId: null, pilots: [] });
});

describe('autoAwardsProcessor repeat grants', () => {
  it('a repeat grant of a stackable award bumps timesEarned on the one entry and keeps the first earnedAt', () => {
    const result = autoAwardsProcessor.process(campaign(), FIRST_OF_JULY);

    expect(
      result.events.some(
        (e) => (e.data as { awardId: string }).awardId === 'first-blood',
      ),
    ).toBe(true);
    const awards = usePilotStore.getState().pilots[0].awards ?? [];
    expect(awards.filter((a) => a.awardId === 'first-blood')).toEqual([
      { ...FIRST_GRANT, timesEarned: 2 },
    ]);
  });
});
