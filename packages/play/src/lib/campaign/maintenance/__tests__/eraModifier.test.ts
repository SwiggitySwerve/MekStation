/** Which faction's row a campaign reads, and where the eras change. */
import { CampaignType } from '@/types/campaign/CampaignType';

import { eraMaintenanceModifier } from '../eraModifier';

const modifier = (
  campaignType: CampaignType,
  year: number,
  factionId: string = campaignType,
) =>
  eraMaintenanceModifier(
    { campaignType, factionId, options: { useEraMods: true } as never },
    new Date(`${year}-06-01T00:00:00.000Z`),
  );

it('reads the mercenary and pirate row, changing with the era', () => {
  const years = [2500, 2900, 3049, 3050, 3067, 3086, 3200];
  const row = [1, 2, 2, 1, 0, 1, 1];
  for (const type of [CampaignType.MERCENARY, CampaignType.PIRATE])
    expect(years.map((year) => modifier(type, year))).toEqual(row);
});

it('adds nothing for ComStar or a Clan', () => {
  expect(modifier(CampaignType.COMSTAR, 3025)).toBe(0);
  expect(modifier(CampaignType.CLAN, 3025)).toBe(0);
});

it('counts a House Command as the four Houses, unless it names Capellan', () => {
  const house = CampaignType.HOUSE_COMMAND;
  expect([2500, 3025, 3060].map((year) => modifier(house, year))).toEqual([
    0, 2, 0,
  ]);
  // The wizard and the Options page write the name with a capital.
  for (const name of ['liao', 'Liao'])
    expect(
      [2500, 3025, 3060].map((year) => modifier(house, year, name)),
    ).toEqual([1, 2, 1]);
});
