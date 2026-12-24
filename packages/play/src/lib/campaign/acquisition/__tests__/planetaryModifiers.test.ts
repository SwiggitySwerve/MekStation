import type { ICampaign } from '@/types/campaign/Campaign';

import { loadStarMap, starMap } from '@/lib/starmap/starMap';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';

import {
  acquisitionModifiers,
  DEFAULT_RATINGS,
  getPlanetaryModifiers,
} from '../planetaryModifiers';

const total = (mods: readonly { value: number }[]) =>
  mods.reduce((sum, { value }) => sum + value, 0);

const DEFAULTS = createDefaultCampaignOptions();

describe('getPlanetaryModifiers', () => {
  it('takes the numbers of the campaign, for industry too', () => {
    const options = {
      ...DEFAULTS,
      partSearchTechC: 4,
      partSearchIndustryD: 3,
      partSearchOutputC: -2,
    };
    expect(getPlanetaryModifiers(DEFAULT_RATINGS, options)).toEqual([
      { name: 'Planet Technology', value: 4 },
      { name: 'Planet Industry', value: 3 },
      { name: 'Planet Output', value: -2 },
    ]);
  });

  it("uses MekHQ's numbers for a save without them", () => {
    const old = Object.fromEntries(
      Object.entries(DEFAULTS).filter(
        ([key]) => !/^partSearch(Tech|Industry|Output)/.test(key),
      ),
    ) as unknown as typeof DEFAULTS;
    expect(getPlanetaryModifiers(DEFAULT_RATINGS, old)).toEqual(
      getPlanetaryModifiers(DEFAULT_RATINGS, DEFAULTS),
    );
  });

  it('makes a planet nobody has rated 2 harder, as MekHQ does', () => {
    expect(total(getPlanetaryModifiers(DEFAULT_RATINGS, DEFAULTS))).toBe(2);
  });

  it('is easiest on an advanced planet with the best output', () => {
    expect(
      total(
        getPlanetaryModifiers(
          {
            tech: 'Advanced',
            industry: 'A',
            output: 'A',
          },
          DEFAULTS,
        ),
      ),
    ).toBe(-3);
  });

  it.each([
    { tech: 'Regressed', industry: 'A', output: 'A' },
    { tech: 'A', industry: 'F', output: 'A' },
    { tech: 'A', industry: 'A', output: 'F' },
  ] as const)('finds nothing on a planet without industry: %o', (ratings) => {
    // The easiest part needs a 2 and two dice never pass 12.
    expect(total(getPlanetaryModifiers(ratings, DEFAULTS))).toBeGreaterThan(12);
  });
});

describe('acquisitionModifiers', () => {
  beforeAll(loadStarMap);

  const at = (
    currentSystemId: string | undefined,
    options: Partial<ICampaign['options']> = {},
  ) => ({
    currentDate: new Date('3025-01-01T00:00:00.000Z'),
    campaignType: CampaignType.MERCENARY,
    currentSystemId,
    options: {
      ...createDefaultCampaignOptions(),
      planetAffectsParts: true,
      // Off, so the rows below show the penalty a Clan part takes.
      noClanPartsFromInnerSphere: false,
      // Off, or nobody outside the Clans trades with this force on their worlds.
      noClanTradeWithOthers: false,
      ...options,
    },
  });

  it.each([
    ['terra', 'clan-er-medium-laser', 6],
    [undefined, 'clan-er-medium-laser', 6],
    ['strana-mechty', 'clan-er-medium-laser', 1],
    ['terra', 'medium-laser', 2],
  ])('on %s a %s is %i harder to find', (system, part, harder) => {
    expect(total(acquisitionModifiers(at(system), part))).toBe(harder);
  });

  it('takes the ratings the planet has on that date', () => {
    const harder = (date: string) =>
      total(
        acquisitionModifiers(
          { ...at('terra'), currentDate: new Date(date) },
          'medium-laser',
        ),
      );
    expect(harder('3025-01-01')).toBe(2);
    expect(harder('3026-01-01')).toBe(0);
    expect(harder('3045-01-01')).toBe(-2);
  });

  it('takes the default for a planet nobody has rated', () => {
    const { currentDate } = at('argos');
    expect(starMap().planetOn('argos', currentDate).ratings).toBeUndefined();
    expect(total(acquisitionModifiers(at('argos'), 'medium-laser'))).toBe(2);
  });

  it('leaves the Clan penalty out when it is off', () => {
    expect(
      total(
        acquisitionModifiers(
          at('terra', { clanPartsPenalty: false }),
          'clan-er-medium-laser',
        ),
      ),
    ).toBe(2);
  });

  it('is nothing until the campaign turns it on', () => {
    const { planetAffectsParts: _, ...older } = createDefaultCampaignOptions();
    expect(
      acquisitionModifiers({ ...at('terra'), options: older }, 'medium-laser'),
    ).toEqual([]);
  });

  it('finds no Clan part on a planet no Clan holds when told so', () => {
    const closed = { noClanPartsFromInnerSphere: true };
    const clan = 'clan-er-medium-laser';
    expect(
      total(acquisitionModifiers(at('terra', closed), clan)),
    ).toBeGreaterThan(12);
    expect(total(acquisitionModifiers(at('strana-mechty', closed), clan))).toBe(
      1,
    );
    expect(
      total(
        acquisitionModifiers(
          at('terra', { ...closed, clanPartsPenalty: false }),
          clan,
        ),
      ),
    ).toBe(2);
  });

  it('adds the set penalty for Clan parts there, 4 in an older save', () => {
    const clan = 'clan-er-medium-laser';
    const harder = (clanPartsFromInnerSpherePenalty?: number) =>
      total(
        acquisitionModifiers(
          at('terra', { clanPartsFromInnerSpherePenalty }),
          clan,
        ),
      );
    expect(harder(7)).toBe(9);
    expect(harder(undefined)).toBe(6);
  });

  it.each([
    ['clan-er-medium-laser', [['Clan Technology', 3]]],
    ['medium-laser', [['Inner Sphere Technology', 1]]],
    // Made by both sides: the smaller penalty.
    ['standard-armor-pt', [['Technology Limit', 1]]],
  ])('names the penalty for ordering %s', (part, named) => {
    const options = {
      planetAffectsParts: false,
      clanAcquisitionPenalty: 3,
      innerSphereAcquisitionPenalty: 1,
    };
    expect(
      acquisitionModifiers(at('terra', options), part).map(
        ({ name, value }) => [name, value],
      ),
    ).toEqual(named);
  });
});
