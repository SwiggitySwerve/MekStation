/** What the order screen promises is what the day's search rolls against. */
import type { IAcquisitionRequest } from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { loadStarMap } from '@/lib/starmap/starMap';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import { searchOdds } from '../searchOdds';

const campaign = (options: object): ICampaign =>
  ({
    currentDate: new Date('3025-06-15T00:00:00Z'),
    campaignType: CampaignType.MERCENARY,
    options: {
      ...createDefaultCampaignOptions(),
      useAcquisitionSystem: true,
      ...options,
    },
  }) as unknown as ICampaign;

const tech = (pilotName: string, experienceLevel: MarketExperienceLevel) =>
  ({
    pilotName,
    experienceLevel,
    primaryRole: CampaignPersonnelRole.MEK_TECH,
    status: CampaignPilotStatus.Active,
  }) as ICampaignRosterEntry;
const STAFF = [
  tech('Ann', MarketExperienceLevel.ELITE),
  tech('Bo', MarketExperienceLevel.GREEN),
];

const LASER = {
  id: 'order',
  partId: 'medium-laser',
  availability: AvailabilityRating.C,
  isConsumable: false,
} as IAcquisitionRequest;

function oddsOf(options: object, staff = STAFF) {
  const odds = searchOdds(campaign(options), staff);
  return typeof odds === 'string' ? odds : odds(LASER);
}

it('uses the fixed table while nobody has to look', () => {
  expect(oddsOf({ partSearchSkill: 'nobody' }, [])).toEqual(oddsOf({}));
  expect(oddsOf({})).toMatchObject({ who: undefined, where: undefined });
});

it('names the most skilled searcher with their own number', () => {
  // Elite technician 4, availability C -2.
  expect(oddsOf({ partSearchSkill: 'anyTech' })).toMatchObject({
    needed: 2,
    who: 'Ann',
  });
});

it('says who to hire when nobody can look', () => {
  expect(oddsOf({ partSearchSkill: 'administration' })).toBe(
    'No one can look for parts. Hire an administrator.',
  );
});

it('names the best planet in reach', async () => {
  await loadStarMap();
  const reach = (partSearchJumps: number) =>
    oddsOf({ planetAffectsParts: true, partSearchJumps });
  const home = reach(0);
  const near = reach(1);
  if (typeof home === 'string' || typeof near === 'string')
    throw new Error('Nobody searched.');
  expect(home.where).toBeUndefined();
  expect(near.where).toEqual(expect.any(String));
  expect(near.needed).toBeLessThanOrEqual(home.needed);
});

it('says when a seller must be found first', () => {
  const seller = (options: object, rollPerItem?: boolean) => {
    const odds = searchOdds(campaign(options), STAFF);
    if (typeof odds === 'string') throw new Error(odds);
    return odds({ ...LASER, rollPerItem }).seller;
  };
  expect(seller({ planetAffectsParts: true }, true)).toBe(true);
  expect(seller({ planetAffectsParts: true })).toBeFalsy();
  expect(seller({}, true)).toBeFalsy();
});
