/**
 * What the years of a part's technology do to a search. MegaMek 48fcb2f64
 * interfaces/ITechnology.java:218-234.
 */
import type { IAcquisitionRequest } from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';

import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';

import { isUnobtainable, partAvailability } from '../partTechnology';
import { asOrdered, searchModifiers } from '../searchPlaces';

/** The names of what changes the roll for a part with no extinct parts on. */
function changes(
  partId: string,
  year: number,
  campaignType = CampaignType.MERCENARY,
  factionId: string = campaignType,
): string[] {
  const date = new Date(Date.UTC(year, 5, 1));
  const campaign = {
    currentDate: date,
    campaignType,
    factionId,
    options: { ...createDefaultCampaignOptions(), noExtinctParts: true },
  } as unknown as ICampaign;
  const request = asOrdered(campaign, {
    partId,
    availability: AvailabilityRating.D,
  } as IAcquisitionRequest);
  return searchModifiers(campaign, undefined, request, date).map(
    ({ name }) => name,
  );
}

describe('years out of use', () => {
  it('counts the Clan years for a Clan campaign, the Inner Sphere years for others', () => {
    // The Clans stopped making the plain medium laser in 2855.
    expect(changes('medium-laser', 3000)).not.toContain('Extinct');
    expect(changes('medium-laser', 3000, CampaignType.CLAN)).toContain(
      'Extinct',
    );
    // CASE: extinct 2840 to 3036 in the Inner Sphere, never among the Clans.
    expect(changes('case', 3000)).toContain('Extinct');
    expect(changes('case', 3000, CampaignType.CLAN)).not.toContain('Extinct');
  });

  it('brings an approximate year back five years early', () => {
    // Guardian ECM: reintroduced "about 3045".
    expect(changes('guardian-ecm', 3039)).toContain('Extinct');
    expect(changes('guardian-ecm', 3040)).not.toContain('Extinct');
  });

  it('spares ComStar what the Inner Sphere later recovered', () => {
    expect(changes('case', 3000, CampaignType.COMSTAR)).not.toContain(
      'Extinct',
    );
    expect(
      changes('case', 3000, CampaignType.MERCENARY, 'comstar'),
    ).not.toContain('Extinct');
  });
});

/** MegaMek 48fcb2f64 interfaces/ITechnology.java calcYearAvailability. */
describe('availability by year and faction', () => {
  const rated = (
    partId: string,
    year: number,
    campaignType = CampaignType.MERCENARY,
  ) => partAvailability({ campaignType }, partId, year);

  it('reads the code of the era', () => {
    // Medium laser B-B-B-B; ER large laser E-F-D-C.
    expect(rated('medium-laser', 3025)).toBe('B');
    expect(rated('er-large-laser', 2700)).toBe('E');
    expect(rated('er-large-laser', 3060)).toBe('D');
    expect(rated('er-large-laser', 3140)).toBe('C');
  });

  it('is one step harder for scarce tech lost in the Succession Wars', () => {
    // ER large laser: F in the Succession Wars, extinct 2950 to 3037.
    expect(rated('er-large-laser', 2900)).toBe('F');
    expect(rated('er-large-laser', 3000)).toBe('X');
    expect(rated('er-large-laser', 3040)).toBe('F');
  });

  it('rates Clan tech for others one harder, and not at all before 3050', () => {
    // Clan ER medium laser X-E-D-C.
    expect(rated('clan-er-medium-laser', 3025)).toBe('X');
    expect(rated('clan-er-medium-laser', 3025, CampaignType.CLAN)).toBe('E');
    expect(rated('clan-er-medium-laser', 3060)).toBe('E');
    expect(rated('clan-er-medium-laser', 3060, CampaignType.CLAN)).toBe('D');
  });

  it('knows nothing about a part the table does not hold', () => {
    expect(rated('armor-points', 3025)).toBeUndefined();
  });

  it('keeps an F* part obtainable, though it rolls as X', () => {
    // F in the Succession Wars and already at its hardest: F*.
    expect(rated('er-large-laser', 3000)).toBe('X');
    expect(
      isUnobtainable(
        { campaignType: CampaignType.MERCENARY },
        'er-large-laser',
        AvailabilityRating.X,
        3000,
      ),
    ).toBe(false);
  });
});
