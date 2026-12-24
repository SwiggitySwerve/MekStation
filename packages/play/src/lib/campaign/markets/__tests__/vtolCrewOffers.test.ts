/** VTOL crews on the personnel market, and the seat they can take. */
import type { ICampaign } from '@/types/campaign/Campaign';

import { crewTradeOf, hasCrewTrade } from '@/lib/campaign/personnel/crewTrade';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';

import { recruitRosterEntry } from '../hiredRecruit';
import { generatePersonnelForDay } from '../personnelMarket';

const DAYS = 4000;

/** Every offer of `DAYS` days, the shared dice always rolling `roll`. */
function offers(campaignType: CampaignType, roll: number) {
  const base: ICampaign = {
    ...createCampaign(
      'Rotors',
      campaignType,
      { personnelMarketStyle: PersonnelMarketStyle.MEKHQ },
      campaignType,
    ),
    id: 'campaign-rotors',
    rngSeed: 42,
  };
  return Array.from({ length: DAYS }, (_, day) =>
    generatePersonnelForDay(
      { ...base, currentDate: new Date(Date.UTC(3025, 0, 1 + day)) },
      () => roll,
    ),
  ).flat();
}

const vtolCrews = (campaignType: CampaignType) =>
  offers(campaignType, 0).filter(
    ({ role }) => role === CampaignPersonnelRole.VEHICLE_CREW_VTOL,
  );

it("offers VTOL crews as often, beside ground crews, as MekHQ's tables", () => {
  // 0.24 ground crews a day, times 222 of 1888 (Clan 114 of 943): about 115.
  for (const type of [CampaignType.MERCENARY, CampaignType.CLAN]) {
    const found = vtolCrews(type);
    expect(found.length).toBeGreaterThan(80);
    expect(found.length).toBeLessThan(150);
    expect(new Set(found.map(({ id }) => id)).size).toBe(found.length);
  }
});

it('rolls them apart from the other offers, whatever those dice give', () => {
  const crews = (roll: number) =>
    offers(CampaignType.MERCENARY, roll).filter(
      ({ role }) => role === CampaignPersonnelRole.VEHICLE_CREW_VTOL,
    );
  expect(crews(0.99)).toEqual(crews(0));
});

it('hires a recruit who can take a VTOL and not a ground vehicle', () => {
  const [offer] = vtolCrews(CampaignType.MERCENARY);
  expect(offer?.skills).toEqual({
    gunnery: expect.any(Number),
    piloting: expect.any(Number),
  });
  expect(offer?.hireCost).toBeGreaterThan(0);
  const recruit = recruitRosterEntry(offer!, new Date('3025-06-01'));
  const seat = (motionType: string) =>
    hasCrewTrade(
      recruit,
      crewTradeOf({
        unitType: motionType === 'VTOL' ? 'VTOL' : 'Vehicle',
        motionType,
      }),
    );
  expect(seat('VTOL')).toBe(true);
  expect(seat('Tracked')).toBe(false);
});
