/** Standing changes the cost of housing on a planet. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import { loadStarMap, starMap } from '@/lib/starmap/starMap';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { FactionStandingLevel } from '@/types/campaign/factionStanding/IFactionStanding';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';

import {
  campaignDayStores,
  useCampaignRosterStore,
} from '../../__tests__/campaignDayStores.test-helpers';
import { createFinancialProcessor } from '../../processors/financialProcessor';
import { housingStandingMultiplier } from '../housingStanding';

const DATE = new Date('3025-01-01T00:00:00Z');

const standing = (regard: number) => ({
  factionId: 'x',
  regard,
  level: FactionStandingLevel.LEVEL_4,
  accoladeLevel: 0,
  censureLevel: 0,
  history: [],
});

/** A company on New Avalon, which House Davion holds. */
function company(
  set: Partial<ICampaignOptions> = {},
  regards: Record<string, number> = { davion: 55 },
  overrides: Partial<ICampaign> = {},
): ICampaign {
  const options: Record<string, unknown> = {
    ...createDefaultCampaignOptions(),
    useRoleBasedSalaries: true,
    useFoodAndHousing: true,
    trackFactionStanding: true,
  };
  delete options.standingChangesHousing;
  return {
    id: 'campaign-001',
    name: 'Test',
    currentDate: DATE,
    currentSystemId: 'new-avalon',
    factionId: 'mercenary',
    forces: new Map(),
    rootForceId: 'root',
    missions: new Map(),
    finances: { transactions: [], balance: new Money(1000000) },
    factionStandings: Object.fromEntries(
      Object.entries(regards).map(([name, value]) => [name, standing(value)]),
    ),
    shoppingList: { items: [] },
    options: { ...(options as unknown as ICampaignOptions), ...set },
    campaignType: CampaignType.MERCENARY,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    unitCombatStates: {},
    ...overrides,
  };
}

const ON = { standingChangesHousing: true };

function charged(campaign: ICampaign): number | undefined {
  const paid = createFinancialProcessor(campaignDayStores).process(
    campaign,
    DATE,
  ).campaign;
  return paid.finances.transactions.find(
    ({ type }) => type === TransactionType.FoodAndHousing,
  )?.amount.amount;
}

beforeAll(async () => {
  useCampaignRosterStore.setState({
    campaignId: 'campaign-001',
    pilots: [
      {
        pilotId: 'person-001',
        pilotName: 'Test Pilot',
        status: CampaignPilotStatus.Active,
        wounds: 0,
        recoveryTime: 0,
        xp: 0,
        campaignXpEarned: 0,
        campaignKills: 0,
        campaignMissions: 0,
        primaryRole: CampaignPersonnelRole.PILOT,
        rankIndex: 0,
        hireDate: new Date('3000-01-01'),
      },
    ],
  });
});

// First, while no test has fetched the map.
it('charges the usual bill while the star map is not loaded', async () => {
  expect(charged(company(ON))).toBe(552);
  await loadStarMap();
});

it("multiplies food and housing by the holder's standing", () => {
  expect(starMap().findSystem('new-avalon', DATE)?.factionCodes).toContain(
    'FS',
  );
  expect(charged(company(ON))).toBe(552 * 0.75);
  expect(charged(company(ON, { davion: 30 }))).toBeCloseTo(552 * 0.85);
});

it('charges as before with the option off or in a save without it', () => {
  expect(charged(company())).toBe(552);
  expect(charged(company({ standingChangesHousing: false }))).toBe(552);
  expect(charged(company({ ...ON, trackFactionStanding: false }))).toBe(552);
});

it('never raises the bill, and leaves it alone during a journey', () => {
  expect(housingStandingMultiplier(company(ON, { davion: -55 }))).toBe(1);
  const travelling = company(
    ON,
    { davion: 55 },
    {
      arrivesOn: '3025-01-10T00:00:00.000Z',
    },
  );
  expect(housingStandingMultiplier(travelling)).toBe(1);
});

it('counts the employer of a contract in this system, not the holder', () => {
  const contract = createContract({
    id: 'contract-1',
    name: 'Garrison',
    employerId: 'liao',
    targetId: 'kurita',
    systemId: 'new-avalon',
    status: MissionStatus.ACTIVE,
    endDate: '3025-12-31',
  });
  const working = (regards: Record<string, number>) =>
    company(ON, regards, { missions: new Map([[contract.id, contract]]) });
  expect(housingStandingMultiplier(working({ davion: 55 }))).toBe(1);
  expect(housingStandingMultiplier(working({ liao: 45 }))).toBe(0.8);
});
