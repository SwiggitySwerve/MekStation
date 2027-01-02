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
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { siteOptions, siteProfile } from '../climate';
import { BANDS, CHOSEN, RELIEF } from '../climateTable';
import { LEAST_RADIUS } from '../pairs';
import { canMake } from '../pairs';

let mockEverything = true;
jest.mock('../pairs', () => {
  const actual = jest.requireActual<typeof import('../pairs')>('../pairs');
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
/** Little enough water for a desert. */
const PARCHED: IClimateFacts = { ...EARTHLIKE, id: 'parched', water: 20 };
/** Recorded as nothing but a name. */
const UNKNOWN: IClimateFacts = { id: 'unknown', airUnrecorded: true };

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
    expect(values('landform')).toEqual([
      'plain',
      'hills',
      'mountains',
      'valley',
      'canyon',
      'coast',
      'islands',
      'crater_field',
      // On a hexagon these have their reason.
      'mountain_side',
      'mountain_climb',
    ]);
    expect(values('water')).toEqual([
      'none',
      'dry_bed',
      'lake',
      'river',
      'sea',
      'frozen_lake',
      'frozen_river',
    ]);
    expect(values('settlement')).toEqual([
      'none',
      'farmland',
      'village',
      'town',
    ]);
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

  it.each(Object.keys(LEAST_RADIUS))(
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
    [AIRLESS, {}, 'river', 'There is no water without air.'],
    [AIRLESS, { climate: 'airless' }, 'lake', 'There is no water without air.'],
    [
      EARTHLIKE,
      { climate: 'airless' },
      'lake',
      'This world has no airless climate.',
    ],
    [FURNACE, {}, 'lake', 'No water stays liquid at 100 °C or more.'],
    [{ ...EARTHLIKE, water: 0 }, {}, 'lake', 'This world has no water.'],
    [PARCHED, { climate: 'desert' }, 'lake', 'A desert site has no lake.'],
  ])('refuses %#: %o %o %s', (facts, choices, water, words) => {
    expect(reason(facts, choices, 'water', water)).toBe(words);
    for (const site of WHOLE)
      expect(() => siteProfile(facts, site, { ...choices, water }, 12)).toThrow(
        new RangeError(words),
      );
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
        latitude: 'temperate',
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

describe('the climates of a world', () => {
  const climates = (facts?: IClimateFacts) =>
    siteOptions({}, 12, facts)
      .climate.filter((entry) => !entry.reason)
      .map((entry) => entry.value);

  it.each([
    [AIRLESS, ['airless', 'volcanic']],
    [FURNACE, ['scorched', 'volcanic']],
    [{ ...EARTHLIKE, kind: 'gas_giant' }, ['airless', 'volcanic']],
    [{ ...EARTHLIKE, kind: 'ice_giant' }, ['airless', 'volcanic']],
    [{ ...EARTHLIKE, kind: 'belt' }, ['airless', 'volcanic']],
    [{ ...EARTHLIKE, pressure: 'trace' }, ['airless', 'volcanic']],
  ] as [IClimateFacts, string[]][])('offers only what %# has', (facts, has) => {
    expect(climates(facts)).toEqual(has);
    for (const climate of SITE_CLIMATES.filter((c) => !has.includes(c))) {
      const words = `This world has no ${climate} climate.`;
      expect(reasonOf(siteOptions({}, 12, facts), 'climate', climate)).toBe(
        words,
      );
      expect(() => siteProfile(facts, 1, { climate }, 12)).toThrow(
        new RangeError(words),
      );
    }
  });

  it('moves no temperature of a world into a chosen climate', () => {
    for (const climate of climates(EARTHLIKE))
      for (const site of WHOLE) {
        const { celsius, latitude, sources } = siteProfile(
          EARTHLIKE,
          site,
          { climate },
          12,
        );
        expect(
          Math.abs(celsius - 30 - BANDS[latitude].celsius),
        ).toBeLessThanOrEqual(5);
        expect(sources.celsius).toBe('planet');
      }
  });

  it('stays as open as unrecorded facts allow', () => {
    expect(climates(UNKNOWN)).toEqual([...SITE_CLIMATES]);
    for (const climate of SITE_CLIMATES)
      expect(siteProfile(UNKNOWN, 1, { climate }, 12).climate).toBe(climate);
    const { celsius: _, ...cold } = EARTHLIKE;
    expect(climates(cold)).toEqual(
      expect.arrayContaining(['frozen', 'scorched', 'temperate']),
    );
    expect(climates(cold)).not.toContain('airless');
  });
});

describe('without a planet', () => {
  const at = (site: number, choices: SiteChoices) =>
    siteProfile(undefined, site, choices, 12);
  const MANY = Array.from({ length: 200 }, (_, i) => i + 1);

  it.each(SITE_CLIMATES)(
    'draws the temperature of a %s site inside its range',
    (climate) => {
      const [low, high] = CHOSEN[climate].celsius;
      const [dry, moist] = CHOSEN[climate].moisture;
      const seen = new Set<number>();
      for (const site of MANY) {
        const got = at(site, { climate });
        expect(got.climate).toBe(climate);
        expect(got.celsius).toBeGreaterThanOrEqual(low);
        expect(got.celsius).toBeLessThanOrEqual(high);
        expect(got.moisture * 100).toBeGreaterThanOrEqual(dry);
        expect(got.moisture * 100).toBeLessThanOrEqual(moist);
        expect(got.sources.celsius).toBe('drawn');
        expect(got.sources.airless).toBe('choice');
        seen.add(got.celsius);
      }
      expect(seen.size).toBeGreaterThan((high - low) / 2);
    },
  );

  it('gives a cold site either side of 0 °C, with water to match', () => {
    for (const water of ['lake', 'frozen_lake'] as const)
      for (const site of WHOLE) {
        const got = at(site, { climate: 'cold', water });
        expect(got.water).toBe(water);
        expect(got.celsius < 0).toBe(water === 'frozen_lake');
      }
  });

  it('keeps every climate open and labels no value planet', () => {
    expect(siteOptions({}, 12).climate.every((entry) => !entry.reason)).toBe(
      true,
    );
    for (const site of MANY)
      expect(Object.values(at(site, {}).sources)).not.toContain('planet');
  });

  it('gives the reason of the nearest miss', () => {
    mockEverything = false;
    expect(
      reasonOf(siteOptions({ landform: 'valley' }, 12), 'water', 'frozen_lake'),
    ).toBe('A valley cannot have a frozen lake.');
  });
});

describe('reasons that are true', () => {
  it.each<[SiteChoices, 'water' | 'climate', string, string]>([
    [
      { latitude: 'polar' },
      'water',
      'dry_bed',
      'No site with these choices has a dry bed.',
    ],
    [
      { latitude: 'polar' },
      'climate',
      'tropical',
      'No site with these choices has a tropical climate.',
    ],
  ])(
    'names the choices, not the world: %o %s %s',
    (choices, dim, value, words) => {
      const options = siteOptions(choices, 12, EARTHLIKE);
      expect(reasonOf(options, dim, value)).toBe(words);
      expect(
        reasonOf(siteOptions({}, 12, EARTHLIKE), dim, value),
      ).toBeUndefined();
      expect(() =>
        siteProfile(EARTHLIKE, 1, { ...choices, [dim]: value }, 12),
      ).toThrow(new RangeError(words));
    },
  );
});

describe('what the facts decide', () => {
  const MANY = Array.from({ length: 300 }, (_, i) => i + 1);
  const of = (facts: IClimateFacts, choices: SiteChoices = {}, site = 1) =>
    siteProfile(facts, site, choices, 12);

  it('grows nothing where no life is recorded, and says so', () => {
    for (const site of WHOLE) {
      const got = of({ ...EARTHLIKE, life: 'none' }, {}, site);
      expect(got.vegetation).toBe(0);
      expect(got.plants).toBe('none');
      expect(got.sources.vegetation).toBe('planet');
    }
  });

  it('grows nothing above 50 °C', () => {
    const hot = { ...EARTHLIKE, id: 'hot', celsius: 80 };
    for (const site of MANY) {
      const got = of(hot, {}, site);
      if (got.celsius > 50) expect(got.vegetation).toBe(0);
    }
  });

  it('puts no snow or ice on a world without water', () => {
    const dry = { ...FRIGID, id: 'dry-frost', water: 0 };
    for (const site of WHOLE) {
      const { groundCover, climate } = of(dry, {}, site);
      const covers = groundCover.map((cover) => cover.terrain);
      expect(covers).not.toContain(TerrainType.Snow);
      expect(covers).not.toContain(TerrainType.Ice);
      if (climate === 'frozen')
        expect(groundCover).toEqual([
          { terrain: TerrainType.Rough, share: 0.2 },
        ]);
    }
  });

  it('draws only the settlements its people allow', () => {
    const empty = { ...EARTHLIKE, id: 'empty', population: 0 };
    const drawn = new Set(MANY.map((site) => of(empty, {}, site).settlement));
    expect(Array.from(drawn).sort()).toEqual(['none', 'outpost']);
  });

  it('draws each value from a stream of its own', () => {
    const rows = MANY.map((site) => of(EARTHLIKE, {}, site));
    const warmth = rows.map((s) => s.celsius - 30 - BANDS[s.latitude].celsius);
    const noise = rows.map((s) => s.relief * 100 - RELIEF[s.landform]);
    const mean = (of: number[]) => of.reduce((a, b) => a + b, 0) / of.length;
    const [a, b] = [mean(warmth), mean(noise)];
    const spread = (of: number[], m: number) =>
      Math.sqrt(mean(of.map((v) => (v - m) ** 2)));
    const together =
      mean(warmth.map((v, i) => (v - a) * (noise[i]! - b))) /
      (spread(warmth, a) * spread(noise, b));
    expect(Math.abs(together)).toBeLessThan(0.2);
  });

  it.each(['pressure', 'taint'] as const)(
    'gives the climate the weaker label when no book publishes the %s',
    (fact) => {
      expect(of({ ...EARTHLIKE, unpublished: [fact] }).sources.climate).toBe(
        'planet_unpublished',
      );
    },
  );
});
