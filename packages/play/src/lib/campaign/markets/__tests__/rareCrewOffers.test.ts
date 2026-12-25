/** VTOL crews and aircraft pilots for hire, and the seats they can take. */
import type { ICampaign } from '@/types/campaign/Campaign';

import { crewTradeOf, hasCrewTrade } from '@/lib/campaign/personnel/crewTrade';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';

import { recruitRosterEntry } from '../hiredRecruit';
import { generatePersonnelForDay } from '../personnelMarket';

const DAYS = 4000;
const VTOL = CampaignPersonnelRole.VEHICLE_CREW_VTOL;
const JET = CampaignPersonnelRole.CONVENTIONAL_AIRCRAFT_PILOT;
const VESSEL = CampaignPersonnelRole.VESSEL_PILOT;
const VESSEL_GUNNER = CampaignPersonnelRole.VESSEL_GUNNER;
const VESSEL_CREW = CampaignPersonnelRole.VESSEL_CREW;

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

const applicants = (campaignType: CampaignType, trade: CampaignPersonnelRole) =>
  offers(campaignType, 0).filter(({ role }) => role === trade);

// 0.24 ground crews a day, times the trade's weight over the ground crews'.
it.each([
  [CampaignType.MERCENARY, VTOL, 80, 150], // 222 of 1888: about 113
  [CampaignType.CLAN, VTOL, 80, 150], // 114 of 943: about 116
  [CampaignType.MERCENARY, JET, 320, 440], // 741 of 1888: about 377
  [CampaignType.CLAN, JET, 0, 0], // not in the Clan table
  [CampaignType.MERCENARY, VESSEL, 38, 85], // 117 of 1888: about 59
  [CampaignType.CLAN, VESSEL, 85, 155], // 117 of 943: about 119
  [CampaignType.MERCENARY, VESSEL_GUNNER, 70, 130], // 195 of 1888: about 99
  [CampaignType.CLAN, VESSEL_GUNNER, 155, 245], // 195 of 943: about 199
  [CampaignType.MERCENARY, VESSEL_CREW, 20, 58], // 74 of 1888: about 38
  [CampaignType.CLAN, VESSEL_CREW, 50, 105], // 74 of 943: about 75
])("%s: %s as often as in MekHQ's tables", (type, trade, least, most) => {
  const found = applicants(type, trade);
  expect(found.length).toBeGreaterThanOrEqual(least);
  expect(found.length).toBeLessThanOrEqual(most);
  expect(new Set(found.map(({ id }) => id)).size).toBe(found.length);
});

it('rolls them apart from the other offers, whatever those dice give', () => {
  const crews = (roll: number) =>
    offers(CampaignType.MERCENARY, roll).filter(({ role }) =>
      [VTOL, JET, VESSEL, VESSEL_GUNNER, VESSEL_CREW].includes(role),
    );
  expect(crews(0.99)).toEqual(crews(0));
});

it.each([
  [VTOL, { unitType: 'VTOL', motionType: 'VTOL' }],
  [JET, { unitType: 'Conventional Fighter' }],
  [VESSEL, { unitType: 'Small Craft' }],
])('hires a %s who can take that seat and no tank', (trade, design) => {
  const [offer] = applicants(CampaignType.MERCENARY, trade);
  expect(offer?.skills).toEqual({
    gunnery: expect.any(Number),
    piloting: expect.any(Number),
  });
  expect(offer?.hireCost).toBeGreaterThan(0);
  const recruit = recruitRosterEntry(offer!, new Date('3025-06-01'));
  const tank = { unitType: 'Vehicle', motionType: 'Tracked' };
  expect(hasCrewTrade(recruit, crewTradeOf(design))).toBe(true);
  expect(hasCrewTrade(recruit, crewTradeOf(tank))).toBe(false);
});
