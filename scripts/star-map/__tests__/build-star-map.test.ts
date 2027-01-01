import type { StarMapTimeline } from '../../../packages/play/src/lib/starmap/starMapFile';

import {
  buildStarMap,
  type ISourceDiplomacy,
  type ISourceFaction,
  type ISourceSystem,
  systemSlug,
} from '../build-star-map';

const faction = (
  key: string,
  extra: Partial<ISourceFaction> = {},
): ISourceFaction => ({
  key,
  name: `The ${key}`,
  color: { red: 1, green: 16, blue: 255 },
  ...extra,
});

const FACTIONS = [
  faction('FS', {
    nameChanges: { 3060: 'Late', 3028: 'Early' },
    capital: 'Atreus (FWL)',
    capitalChanges: { 2900: 'New Avalon' },
  }),
  faction('DC'),
  faction('ABN', { tags: ['ABANDONED'] }),
  faction('IND'),
  faction('CLAN', { tags: ['CLAN'] }),
];

/** One main planet with these events. */
const system = (
  id: string,
  event: NonNullable<ISourceSystem['planet']>[number]['event'] = [],
  others: ISourceSystem['planet'] = [],
): ISourceSystem => ({
  id,
  spectralType: { source: 'a book', value: 'G2V' },
  xcood: 3,
  ycood: 4.5,
  primarySlot: { source: 'a book', value: 2 },
  planet: [
    ...others,
    {
      name: id,
      sysPos: 2,
      type: 'TERRESTRIAL',
      gravity: { source: 'x', value: 0.9 },
      event,
    },
  ],
});

const build = (...worlds: ISourceSystem[]) =>
  buildStarMap({
    commit: 'abc',
    notice: ['the notice'],
    factions: FACTIONS,
    worlds,
    jumpPoints: [{ id: 'P 1', xcood: 1, ycood: 2, spectralType: 'M9V' }],
    diplomacy: [],
  });

/** An owner timeline with faction codes in place of numbers. */
function owners(map: ReturnType<typeof build>, timeline: StarMapTimeline) {
  return Array.from({ length: timeline.length / 2 }, (_, index) => [
    timeline[index * 2],
    map.owners[timeline[index * 2 + 1]]
      .map((at) => map.factions[at][0])
      .join('/'),
  ]);
}

it('keeps the owner the map begins with and every later change once', () => {
  const map = build(
    system('A', [
      { date: '3040-01-19', faction: { source: 'canon', value: ['FS', 'DC'] } },
      { date: '2300-01-01', faction: 'IND' },
      { date: '2700-05-05', faction: 'DC.PDZ' },
      { date: '2900-01-01', faction: 'DC' },
      { date: '3050-02-03', faction: ['FS'] },
    ]),
  );
  expect(owners(map, map.worlds[0][6])).toEqual([
    [0, 'DC'],
    [30400119, 'DC/FS'],
    [30500203, 'FS'],
  ]);
});

it('counts every planet of a system, and an abandoned one only alone', () => {
  const map = build(
    system(
      'A',
      [{ date: '2800-01-01', faction: 'ABN' }],
      [
        {
          name: 'Other',
          sysPos: 1,
          event: [
            { date: '2700-01-01', faction: 'FS' },
            { date: '2850-01-01', faction: 'ABN' },
          ],
        },
      ],
    ),
  );
  expect(owners(map, map.worlds[0][6])).toEqual([
    [0, 'FS'],
    [28500101, 'ABN'],
  ]);
});

it('writes ratings as technology, industry, output, materials and farming', () => {
  const map = build(
    system('A', [
      { date: '2500-01-01', socioIndustrial: 'ADV-A-B-C-D' },
      { date: '2900-01-01', socioIndustrial: { value: 'X-X-B-D-F' } },
    ]),
  );
  const [, first, day, second] = map.worlds[0][7];
  expect([map.ratings[first], day, map.ratings[second]]).toEqual([
    'VACBD',
    29000101,
    'RFDBF',
  ]);
});

it('leaves small changes of the population out', () => {
  const map = build(
    system('A', [
      { date: '2700-01-01', population: 1_234_567 },
      { date: '2800-01-01', population: 1_500_000 },
      { date: '2900-01-01', population: 3_000_000 },
      { date: '3000-01-01', population: 0 },
    ]),
  );
  expect(map.worlds[0][8]).toEqual([
    0, 1_200_000, 29000101, 3_000_000, 30000101, 0,
  ]);
});

it('keeps a smaller change that moves the share of applicants by over a tenth', () => {
  const map = build(
    planetOf('A', { event: [lived('2900-01-01', 6_600_000)] }, []),
    planetOf('B', {
      event: [
        lived('2900-01-01', 6_800_000),
        // A share of 0.91 becomes 1: under a tenth, so it is left out.
        lived('3000-01-01', 7_600_000),
      ],
    }),
    // The main planet stands still; the system as a whole does not.
    planetOf('C', { event: [lived('2900-01-01', 100_000)] }, [
      {
        sysPos: 1,
        type: 'TERRESTRIAL',
        event: [lived('2900-01-01', 6_500_000), lived('3000-01-01', 8_900_000)],
      },
    ]),
  );
  expect(map.worlds[1][8]).toEqual([29000101, 6_800_000]);
  expect(map.totals).toEqual([
    ['c', [29000101, 6_600_000, 30000101, 9_000_000]],
  ]);
  const grown = build(
    system('D', [
      { date: '2900-01-01', population: 6_600_000 },
      // 0.88 of the applicants become all of them.
      { date: '3000-01-01', population: 9_000_000 },
    ]),
  );
  expect(grown.worlds[0][8]).toEqual([
    29000101, 6_600_000, 30000101, 9_000_000,
  ]);
});

it('writes the star and when a recharge station stands', () => {
  const map = build(
    {
      ...system('A'),
      event: [
        { date: '2400-01-01', zenithCharge: true },
        { date: '2800-01-01', nadirCharge: { source: 'x', value: true } },
        { date: '2900-01-01', zenithCharge: false },
        { date: '3000-01-01', nadirCharge: false },
      ],
    },
    {
      ...system('B'),
      spectralType: 'M4III',
      event: [{ date: '2400-01-01', nadirCharge: false }],
    },
  );
  expect(map.worlds[0].slice(9, 11)).toEqual([42, [0, 1, 30000101, 0]]);
  expect(map.worlds[1].slice(9, 11)).toEqual([64, []]);
  expect(() => build({ ...system('C'), spectralType: 'DA4' })).toThrow(
    'Unknown star',
  );
});

it('keeps the ids and names campaigns were saved with', () => {
  const map = build(system('Solaris'), system('Atreus (FWL)'), system('Terra'));
  expect(map.worlds.map(([id, name, source]) => [id, name, source])).toEqual([
    ['solaris-vii', 'Solaris VII', 'Solaris'],
    ['atreus', 'Atreus', 'Atreus (FWL)'],
    ['terra', 'Terra', 0],
    ['alpha-coronis', 'Alpha Coronis', -1],
    ['black-brian', 'Black Brian', -1],
  ]);
});

it('copies places, gravity, faction names by year and the notice', () => {
  const map = build(system('A', [{ date: '2700-01-01', faction: 'FS' }]));
  expect(map.worlds[0].slice(3, 6)).toEqual([3, 4.5, 0.9]);
  expect(map.factions[0]).toEqual([
    'FS',
    'The FS',
    '#0110ff',
    '',
    [
      [3028, 'Early'],
      [3060, 'Late'],
    ],
    [
      [0, 'atreus'],
      [2900, 'new-avalon'],
    ],
  ]);
  expect(map.notice).toEqual(['the notice']);
  expect(map.source).toContain('/abc/');
  expect(map.jumpPoints).toEqual([['P 1', 1, 2, 69]]);
});

/** The row of a system whose main planet has these facts as well. */
const mainRow = (planet: object, event?: object) => {
  const world = system('A');
  return build({
    ...world,
    planet: [
      {
        ...world.planet![0],
        ...planet,
        ...(event && { event: [{ date: '3000-01-01', ...event }] }),
      },
    ],
  }).worlds[0];
};

describe('the facts of the main planet', () => {
  const bodyOf = (planet: object) => mainRow(planet)[12];
  const book = (value: unknown, source = 'A Book, pg. 1') => ({
    source,
    value,
  });

  it('holds temperature, water, life and kind', () => {
    expect(
      bodyOf({
        temperature: 31,
        water: 37,
        lifeForm: 'BIRD',
        type: 'ICE_GIANT',
        gravity: 1,
      }),
    ).toEqual([31, 37, 7, 4, 0]);
    // The fixture's gravity names a source, so its bit is set.
    expect(bodyOf({ water: 0, lifeForm: 'NONE' })).toEqual([null, 0, 0, 0, 1]);
  });

  it.each(
    [
      'NONE',
      'MICROBE',
      'PLANT',
      'INSECT',
      'FISH',
      'AMPHIBIAN',
      'REPTILE',
      'BIRD',
      'MAMMAL',
    ].map((word, place) => [word, place]),
  )('writes the life %s as %i', (lifeForm, place) => {
    expect(bodyOf({ lifeForm })?.[2]).toBe(place);
  });

  it.each(
    [
      'TERRESTRIAL',
      'DWARF_TERRESTRIAL',
      'GIANT_TERRESTRIAL',
      'GAS_GIANT',
      'ICE_GIANT',
      'ASTEROID_BELT',
    ].map((word, place) => [word, place]),
  )('writes the kind %s as %i', (type, place) => {
    expect(bodyOf({ type })?.[3]).toBe(place);
  });

  it('writes nothing, not -100, where no temperature is recorded', () => {
    expect(bodyOf({ gravity: 1 })).toEqual([null, null, null, 0, 0]);
  });

  it('marks what a book publishes, one bit for each fact', () => {
    const published = (field: string, value: unknown) =>
      bodyOf({ gravity: 1, [field]: book(value) })?.[4];
    expect([
      published('gravity', 1),
      published('pressure', 'THIN'),
      published('atmosphere', 'BREATHABLE'),
      published('temperature', 20),
      published('water', 5),
      published('lifeForm', 'FISH'),
    ]).toEqual([1, 2, 4, 8, 16, 32]);
  });

  it.each([
    ['canon', 8],
    ['MWDA world profiles', 8],
    ['', 0],
    ['noncanon', 0],
    ['non-canon', 0],
    ['SUCS', 0],
    ['curated estimate', 0],
    ['assumption', 0],
  ])('takes the source "%s" as %i', (source, bits) => {
    expect(bodyOf({ gravity: 1, temperature: book(20, source) })?.[4]).toBe(
      bits,
    );
  });

  it('refuses a word it does not know, and facts that change by date', () => {
    expect(() => bodyOf({ lifeForm: 'SLIME' })).toThrow('Unknown life SLIME');
    expect(() => bodyOf({ type: 'MOON' })).toThrow('Unknown kind MOON');
    expect(() => bodyOf({ type: undefined })).toThrow('Unknown kind');
    for (const event of [{ water: 1 }, { lifeForm: 'FISH' }, { type: 'X' }]) {
      expect(() => mainRow({}, event)).toThrow('changes by date');
    }
  });
});

describe('the air of the main planet', () => {
  const MILD = { temperature: -30 };
  const airOf = (planet: object, event?: object) => mainRow(planet, event)[11];

  it.each([
    // As cold as MekHQ takes a planet without a temperature (Planet.java:82).
    ['is deadly cold when nobody recorded it', {}, [null, 0, -100]],
    [
      'is 0 when standard and breathable',
      {
        pressure: { source: 'x', value: 'STANDARD' },
        atmosphere: 'BREATHABLE',
        temperature: { source: 'x', value: 50 },
      },
      0,
    ],
    ['holds the pressure', { ...MILD, pressure: 'VERY_HIGH' }, ['very_high']],
    [
      'reads the older name of thin air',
      { ...MILD, pressure: 'LOW' },
      ['thin'],
    ],
    ['holds extreme heat', { temperature: 51 }, [null, 0, 51]],
    [
      'holds extreme cold beside poison',
      { atmosphere: 'TAINTED_POISON', temperature: -31 },
      ['standard', 'tainted_poison', -31],
    ],
    [
      'counts no air as no poison',
      { ...MILD, pressure: 'VACUUM', atmosphere: 'NONE' },
      ['vacuum'],
    ],
    [
      'holds the poison beside standard pressure',
      { ...MILD, atmosphere: { source: 'x', value: 'TOXIC_POISON' } },
      ['standard', 'toxic_poison'],
    ],
  ])('%s', (_, planet, air) => expect(airOf(planet)).toEqual(air));

  it('is left out where the main planet is not listed', () => {
    const world = system('A');
    const planet = [{ ...world.planet![0], sysPos: 99 }];
    expect(build({ ...world, planet }).worlds[0].slice(11)).toEqual([]);
  });

  it('refuses a word it does not know, and air that changes by date', () => {
    expect(() => airOf({ pressure: 'SOUP' })).toThrow('Unknown pressure SOUP');
    expect(() => airOf({ atmosphere: 'SOUP' })).toThrow('Unknown air SOUP');
    expect(() => airOf({}, { pressure: 'THIN' })).toThrow('changes by date');
    expect(() => airOf({}, { temperature: 60 })).toThrow('changes by date');
  });
});

it('refuses an unknown faction and two systems with one id', () => {
  expect(() =>
    build(system('A', [{ date: '2700-01-01', faction: 'NOPE' }])),
  ).toThrow('Unknown faction NOPE');
  expect(() => build(system('St. Ives'), system('St Ives'))).toThrow(
    'share an id',
  );
});

it('makes an id from any name', () => {
  expect(systemSlug("Bob's Château (FS)")).toBe('bobs-chateau-fs');
});

it('writes diplomacy as dated rows and appends a guest without systems', () => {
  const diplomacy: ISourceDiplomacy[] = [
    {
      wars: [
        {
          start: '3040-01-01',
          end: new Date('3041-02-03T00:00:00Z'),
          // XX has no faction file and is left out.
          parties: [
            { factions: ['FS', 'DC', 'XX'] },
            { factions: ['FS', 'IND'], end: '3040-05-05' },
          ],
        },
      ],
      containedFactions: [
        { host: 'FS', contained: 'CLAN', fraction: 0.5, opponents: ['DC'] },
      ],
    },
  ];
  const map = buildStarMap({
    commit: 'abc',
    notice: [],
    factions: FACTIONS,
    worlds: [system('A', [{ date: '2300-01-01', faction: 'FS' }])],
    jumpPoints: [],
    diplomacy,
  });
  expect(map.diplomacy).toEqual([
    ['war', 30400101, 30410203, ['FS', 'DC']],
    ['war', 30400101, 30400505, ['FS', 'IND']],
    ['contained', 0, 0, ['FS', 'CLAN'], 0.5, ['DC']],
  ]);
  expect(map.factions.map(([code]) => code)).toEqual(['FS', 'IND', 'CLAN']);
  expect(map.factionFacts.map(([code]) => code)).toEqual(
    map.factions.map(([code]) => code),
  );
});

it('rates the hiring hall of a system by its best planet', () => {
  const map = build(
    system(
      'A',
      [
        // HPG A (5) and technology A (3) make a standard hall.
        {
          date: '2700-01-01',
          faction: 'FS',
          population: 9,
          hpg: 'A',
          socioIndustrial: 'A-A-A-A-A',
        },
        // Clans keep no hiring hall; a hall the source names overrules that.
        { date: '2900-01-01', faction: 'CLAN' },
        { date: '3000-01-01', hiringHall: { value: 'GREAT' } },
      ],
      [
        {
          name: 'Other',
          sysPos: 1,
          // HPG B (3) and technology C (1) reach 4, one short of minor.
          event: [
            {
              date: '2700-01-01',
              faction: 'FS',
              population: 9,
              hpg: 'B',
              socioIndustrial: 'C-C-C-C-C',
            },
            { date: '2950-01-01', socioIndustrial: 'B-C-C-C-C' },
          ],
        },
      ],
    ),
    // Nobody lives here.
    system('B', [{ date: '2700-01-01', faction: 'FS', hpg: 'A' }]),
  );
  expect(map.halls).toEqual([
    ['a', [0, 3, 29000101, 0, 29500101, 2, 30000101, 4]],
  ]);
});

/** A main planet of these fields, in a system with these other planets. */
const planetOf = (
  id: string,
  fields: Record<string, unknown>,
  others: ISourceSystem['planet'] = [],
): ISourceSystem => ({
  ...system(id),
  planet: [
    ...others,
    { name: id, sysPos: 2, type: 'ASTEROID_BELT', ...fields },
  ],
});

it('keeps air nobody recorded apart from ordinary air', () => {
  const ordinary = { pressure: 'STANDARD', atmosphere: 'BREATHABLE' };
  const map = build(
    planetOf('A', { temperature: 20 }),
    planetOf('B', { temperature: -89 }),
    planetOf('C', { ...ordinary, temperature: 20 }),
    planetOf('D', { pressure: 'VACUUM', temperature: 20 }),
  );
  expect(map.worlds.slice(0, 4).map((row) => row[11])).toEqual([
    [null],
    [null, 0, -89],
    0,
    ['vacuum'],
  ]);
});

const lived = (date: string, population: number) => ({ date, population });

it('adds up the people of every planet, by day', () => {
  const map = build(
    planetOf('A', { event: [lived('3000-01-01', 670_000)] }, [
      { sysPos: 1, type: 'TERRESTRIAL', event: [lived('2900-01-01', 232e6)] },
      { sysPos: 3, type: 'TERRESTRIAL', event: [lived('3050-01-01', 400e6)] },
    ]),
    planetOf('B', { event: [lived('3000-01-01', 5000)] }),
  );
  expect(map.worlds[0][8]).toEqual([30000101, 670_000]);
  // B has one planet with people: its own count is the total.
  expect(map.totals).toEqual([
    ['a', [29000101, 230_000_000, 30500101, 630_000_000]],
  ]);
});

it('lets the entry that names a book win a day two entries share', () => {
  const canon = {
    date: '3050-06-30',
    faction: { source: 'canon', value: ['FS'] },
  };
  const fan = {
    date: '3050-06-30',
    faction: { source: 'SUCS', value: ['DC'] },
  };
  const bare = { date: '3060-01-01', faction: 'IND' };
  const later = { date: '3060-01-01', faction: 'DC' };
  for (const event of [
    [canon, fan, bare, later],
    [fan, canon, bare, later],
  ]) {
    const map = build(system('A', event));
    // Where neither names a book, the later one in the file holds, as before.
    expect(owners(map, map.worlds[0][6])).toEqual([
      [30500630, 'FS'],
      [30600101, 'DC'],
    ]);
  }
});

it('keeps the day a world was renamed, and no name it already had', () => {
  const map = build(
    system('Adhara', [
      { date: '2108-12-05', name: 'Adhara' },
      { date: '3040-01-01', name: 'Trip' },
      { date: '3150-01-01', name: 'Adhara' },
    ]),
    system('Plain', [{ date: '2108-12-05', name: 'Plain' }]),
  );
  expect(map.names).toEqual([
    ['adhara', [30400101, 'Trip', 31500101, 'Adhara']],
  ]);
});

// Codes are twice the class (none 0, D 1, C 2, B 3, A 4), plus one where a
// book publishes the entry.
it('writes the main planet’s HPG station by day, published or not', () => {
  const map = build(
    system('A', [
      { date: '2600-01-01', hpg: 'C' },
      { date: '2900-02-02', hpg: { source: 'canon', value: 'A' } },
      { date: '2950-03-03', hpg: 'A' },
      { date: '3132-08-07', hpg: { source: 'canon', value: 'X' } },
      { date: '3140-01-01', hpg: 'X' },
      { date: '3150-01-01', hpg: { source: 'a book', value: 'D' } },
    ]),
    system('B', [{ date: '2900-01-01', faction: 'DC' }]),
    system('C', [{ date: '2900-01-01', hpg: 'X' }]),
  );
  expect(map.hpg).toEqual([
    [
      'a',
      [0, 4, 29000202, 9, 29500303, 8, 31320807, 1, 31400101, 0, 31500101, 3],
    ],
  ]);
});

it.each([
  // Better from a later day on, and only while the main planet's is gone.
  [[{ date: '2900-01-01', hpg: 'C' }], [{ date: '3000-01-01', hpg: 'A' }]],
  [
    [
      { date: '2900-01-01', hpg: 'A' },
      { date: '3132-08-07', hpg: 'X' },
    ],
    [{ date: '2900-01-01', hpg: 'B' }],
  ],
  [[], [{ date: '2900-01-01', hpg: 'D' }]],
])('stops where another planet has a better station', (main, other) => {
  const moon = { name: 'moon', sysPos: 1, type: 'TERRESTRIAL', event: other };
  expect(() => build(system('Rich Moon', main, [moon]))).toThrow(
    'Rich Moon has a better HPG station off its main planet',
  );
});

it('takes a system whose other planets never have a better station', () => {
  const moon = {
    name: 'moon',
    sysPos: 1,
    type: 'TERRESTRIAL',
    event: [{ date: '3000-01-01', hpg: 'B' }],
  };
  const map = build(system('A', [{ date: '2900-01-01', hpg: 'B' }], [moon]));
  expect(map.hpg).toEqual([['a', [29000101, 6]]]);
});

it('stops at a station class it does not know', () => {
  expect(() => build(system('A', [{ date: '2900-01-01', hpg: 'E' }]))).toThrow(
    'Unknown HPG station',
  );
});
