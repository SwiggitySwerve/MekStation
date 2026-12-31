/**
 * Which sites a planet can have. Most rules are asked with a generator that
 * makes everything, so that they hold for the landforms and settlements still
 * to come.
 */
import type {
  IClimateFacts,
  ISiteOptions,
  SiteChoices,
} from '@/types/battlefield/SiteOptions';

import {
  type ISiteProfile,
  type Landform,
  type SiteWater,
  LANDFORMS,
  LATITUDES,
  SETTLEMENTS,
  SITE_CLIMATES,
  SITE_WATERS,
} from '@/types/battlefield/SiteProfile';

import { siteOptions, siteProfile } from '../climate';
import { canMake } from '../ground';

let mockEverything = true;
jest.mock('../ground', () => {
  const actual = jest.requireActual<typeof import('../ground')>('../ground');
  return {
    ...actual,
    canMake: (...args: Parameters<typeof actual.canMake>) =>
      mockEverything || actual.canMake(...args),
  };
});
beforeEach(() => {
  mockEverything = true;
});

/** A temperate, settled world with air and water, all of it published. */
const EARTHLIKE: IClimateFacts = {
  id: 'earthlike',
  celsius: 30,
  water: 70,
  life: 'mammals',
  kind: 'terrestrial',
  population: 5_000_000_000,
  industry: 'A',
  farming: 'A',
};
const AIRLESS: IClimateFacts = {
  id: 'rock',
  pressure: 'vacuum',
  celsius: 20,
  water: 0,
  kind: 'terrestrial',
};
const FRIGID: IClimateFacts = { ...EARTHLIKE, id: 'frigid', celsius: -30 };
const FURNACE: IClimateFacts = { ...EARTHLIKE, id: 'furnace', celsius: 200 };

const WHOLE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const DIMENSIONS = ['climate', 'landform', 'water', 'settlement'] as const;

const reasonOf = (
  options: ISiteOptions,
  dimension: (typeof DIMENSIONS)[number],
  value: string,
): string | undefined => {
  const entry = options[dimension].find((o) => o.value === value);
  if (!entry) throw new Error(`${value} is not listed`);
  return entry.reason;
};

describe('which entries are listed', () => {
  it('leaves out what the generator cannot make, with no reason', () => {
    mockEverything = false;
    const options = siteOptions({}, 12, EARTHLIKE);
    const values = (d: (typeof DIMENSIONS)[number]) =>
      options[d].map((o) => o.value);
    expect(values('climate')).toEqual([...SITE_CLIMATES]);
    expect(values('landform')).toEqual(['plain', 'hills', 'valley']);
    expect(values('water')).toEqual([
      'none',
      'dry_bed',
      'lake',
      'river',
      'frozen_lake',
      'frozen_river',
    ]);
    expect(values('settlement')).toEqual(['none']);
  });

  it('lists every entry once everything can be made', () => {
    const options = siteOptions({}, 12);
    expect(options.landform.map((o) => o.value)).toEqual([...LANDFORMS]);
    expect(options.water.map((o) => o.value)).toEqual([...SITE_WATERS]);
    expect(options.settlement.map((o) => o.value)).toEqual([...SETTLEMENTS]);
  });

  it('says why a valley cannot have a lake', () => {
    mockEverything = false;
    expect(
      reasonOf(
        siteOptions({ landform: 'valley' }, 12, EARTHLIKE),
        'water',
        'lake',
      ),
    ).toBe('A valley cannot have a lake.');
  });
});

describe('reasons', () => {
  const reason = (
    facts: IClimateFacts,
    choices: SiteChoices,
    dimension: (typeof DIMENSIONS)[number],
    value: string,
    radius = 12,
  ) => reasonOf(siteOptions(choices, radius, facts), dimension, value);

  it.each(['mountains', 'coast', 'islands'])(
    'wants a map of radius 8 for %s',
    (landform) => {
      const at = (radius: number) =>
        reason(EARTHLIKE, {}, 'landform', landform, radius);
      expect(at(5)).toMatch(/need.* a map of radius 8 or more\.$/);
      expect(at(8)).toBeUndefined();
      expect(() =>
        siteProfile(EARTHLIKE, 1, { landform: landform as Landform }, 5),
      ).toThrow(at(5));
    },
  );

  it.each<[IClimateFacts, SiteChoices, SiteWater, string]>([
    [FRIGID, {}, 'lake', 'Lakes freeze below 0 °C.'],
    [FRIGID, {}, 'river', 'Rivers freeze below 0 °C.'],
    [FRIGID, {}, 'sea', 'The sea freezes below -5 °C.'],
    [EARTHLIKE, { climate: 'frozen' }, 'lake', 'Lakes freeze below 0 °C.'],
    [AIRLESS, {}, 'river', 'There is no liquid water without air.'],
    [
      EARTHLIKE,
      { climate: 'airless' },
      'lake',
      'There is no liquid water without air.',
    ],
    [FURNACE, {}, 'lake', 'No water stays liquid at 100 °C or more.'],
    [{ ...EARTHLIKE, water: 0 }, {}, 'lake', 'This world has no water.'],
    [EARTHLIKE, { climate: 'desert' }, 'lake', 'A desert site has no lake.'],
  ])('refuses %#: %o %o %s', (facts, choices, water, words) => {
    expect(reason(facts, choices, 'water', water)).toBe(words);
    for (const site of WHOLE)
      expect(() => siteProfile(facts, site, { ...choices, water }, 12)).toThrow(
        new RangeError(words),
      );
  });

  it('lets a chosen climate bring water back to a dry, airless world', () => {
    const profile = siteProfile(
      AIRLESS,
      1,
      { climate: 'temperate', water: 'river' },
      12,
    );
    expect(profile).toMatchObject({ water: 'river', airless: false });
  });

  it('offers a choice that only some sites of a world can have, and every site then has it', () => {
    // -5 to 20 °C on the ground: liquid at some latitudes, frozen at others.
    const mild = { ...EARTHLIKE, id: 'mild', celsius: 10 };
    for (const water of ['lake', 'frozen_lake'] as const) {
      expect(reason(mild, {}, 'water', water)).toBeUndefined();
      for (const site of WHOLE) {
        const profile = siteProfile(mild, site, { water }, 12);
        expect(profile.water).toBe(water);
        if (water === 'lake') expect(profile.celsius).toBeGreaterThanOrEqual(0);
        else expect(profile.celsius).toBeLessThan(0);
      }
    }
  });

  it.each([EARTHLIKE, AIRLESS, FRIGID, FURNACE])(
    'agrees with siteProfile about every entry of $id',
    (facts) => {
      const given: SiteChoices[] = [
        {},
        ...SITE_CLIMATES.map((climate) => ({ climate })),
        ...LANDFORMS.map((landform) => ({ landform })),
        ...SITE_WATERS.map((water) => ({ water })),
        ...LATITUDES.map((latitude) => ({ latitude })),
      ];
      const wrong: string[] = [];
      for (const everything of [true, false]) {
        mockEverything = everything;
        for (const radius of [5, 12])
          for (const choices of given) {
            const options = siteOptions(choices, radius, facts);
            for (const dimension of DIMENSIONS)
              for (const { value, reason: why } of options[dimension]) {
                const asked = { ...choices, [dimension]: value } as SiteChoices;
                for (const site of [1, 2, 3]) {
                  let said: string | undefined;
                  let got: ISiteProfile | undefined;
                  try {
                    got = siteProfile(facts, site, asked, radius);
                  } catch (error) {
                    said = (error as RangeError).message;
                  }
                  const holds =
                    !got ||
                    (Object.entries(asked).every(
                      ([key, v]) => got[key as keyof ISiteProfile] === v,
                    ) &&
                      canMake(got.landform, got.water, got.settlement));
                  if (said !== why || !holds)
                    wrong.push(
                      `${radius} ${JSON.stringify(asked)} ${site}: ${why} / ${said}`,
                    );
                }
              }
          }
      }
      expect(wrong.slice(0, 5)).toEqual([]);
    },
  );

  it('offers Tharkad its cities, cold as much of it is', () => {
    const tharkad = {
      ...EARTHLIKE,
      id: 'tharkad',
      celsius: 20,
      water: 80,
      population: 4_900_000_000,
    };
    for (const choices of [
      {},
      { climate: 'cold' },
      { climate: 'frozen' },
    ] as const)
      expect(reason(tharkad, choices, 'settlement', 'city')).toBeUndefined();
    expect(
      siteProfile(tharkad, 1, { climate: 'frozen', settlement: 'city' }, 12)
        .settlement,
    ).toBe('city');
  });
});

describe('where a value comes from', () => {
  const sources = (facts: IClimateFacts, choices: SiteChoices = {}) =>
    siteProfile(facts, 3, choices, 12).sources;

  it('calls a recorded fact planet and a draw drawn', () => {
    expect(sources(EARTHLIKE)).toMatchObject({
      climate: 'planet',
      celsius: 'planet',
      moisture: 'planet',
      airless: 'planet',
      latitude: 'drawn',
      landform: 'drawn',
      water: 'drawn',
      settlement: 'drawn',
      relief: 'drawn',
      vegetation: 'drawn',
      groundCover: 'assumed',
      style: 'assumed',
    });
  });

  it('says when no book publishes a fact', () => {
    const facts = { ...EARTHLIKE, unpublished: ['celsius'] as const };
    expect(sources(facts)).toMatchObject({
      celsius: 'planet_unpublished',
      climate: 'planet_unpublished',
      moisture: 'planet',
    });
    expect(sources({ ...EARTHLIKE, unpublished: ['pressure'] }).airless).toBe(
      'planet_unpublished',
    );
    expect(sources({ ...EARTHLIKE, airUnrecorded: true }).airless).toBe(
      'assumed',
    );
  });

  it('calls a choice a choice', () => {
    expect(
      sources(EARTHLIKE, {
        climate: 'wet',
        latitude: 'polar',
        landform: 'hills',
        water: 'none',
        settlement: 'none',
      }),
    ).toMatchObject({
      climate: 'choice',
      latitude: 'choice',
      landform: 'choice',
      water: 'choice',
      settlement: 'choice',
      airless: 'choice',
    });
  });

  it('turns the label of a fact taken away and moves no other draw', () => {
    for (const site of WHOLE) {
      const { celsius: _, ...without } = EARTHLIKE;
      const before = siteProfile(EARTHLIKE, site, {}, 12);
      const after = siteProfile(without, site, {}, 12);
      expect(before.sources.celsius).toBe('planet');
      expect(after.sources.celsius).toBe('drawn');
      expect(after.sources.climate).toBe('drawn');
      expect(after.latitude).toBe(before.latitude);
      // Noise on the same table value: the same draw, whatever else changed.
      if (after.landform === before.landform)
        expect(after.relief).toBe(before.relief);
    }
  });
});

describe('site numbers', () => {
  it('gives the same site for the same world, number and choices', () => {
    expect(siteProfile(EARTHLIKE, 7, {}, 12)).toEqual(
      siteProfile(EARTHLIKE, 7, {}, 12),
    );
  });

  it('moves no other value when what was drawn is chosen', () => {
    for (const site of WHOLE) {
      const drawn = siteProfile(EARTHLIKE, site, {}, 12);
      for (const key of ['latitude', 'landform'] as const) {
        const chosen = siteProfile(EARTHLIKE, site, { [key]: drawn[key] }, 12);
        expect({ ...chosen, sources: {} }).toEqual({ ...drawn, sources: {} });
      }
    }
  });

  it('gives other sites for other numbers', () => {
    const sites = new Set(
      Array.from({ length: 50 }, (_, i) =>
        JSON.stringify(siteProfile(EARTHLIKE, i + 1, {}, 12)),
      ),
    );
    expect(sites.size).toBeGreaterThan(5);
  });
});
