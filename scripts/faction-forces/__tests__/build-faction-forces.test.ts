/** The port of the force generator's table, on a source small enough to sum. */
import { DOMParser, type Element } from '@xmldom/xmldom';

import { buildFactionForces, sharesOf } from '../build-faction-forces';
import { createUnitMatcher } from '../match-units';
import {
  createRatGenerator,
  AIRCRAFT_WEIGHTS,
  TROOP_WEIGHTS,
  type IRatChassis,
  type IRatEraFaction,
  type IRatFaction,
  type IRatModel,
  type IRatSource,
} from '../rat-generator';
import { readEra } from '../read-source';

const RATINGS = ['F', 'D', 'C', 'B', 'A'];

const faction = (
  key: string,
  parents: string[] = [],
  ratingLevels: string[] = RATINGS,
): IRatFaction => ({ key, clan: false, ratingLevels, parents });

const model = (id: string): IRatModel => ({
  id,
  introYear: 2900,
  tonnage: 50,
  clanOrMixed: false,
  starLeague: false,
});

/** A chassis with one model, which every faction rates alike. */
const chassis = (
  id: string,
  availability: string,
  more: { omni?: string; roles?: string; ofModel?: string } = {},
): IRatChassis => ({
  name: id,
  omni: more.omni,
  availability,
  models: [
    {
      model: model(id),
      availability: more.ofModel ?? 'General:8',
      roles: more.roles,
    },
  ],
});

const source = (
  units: IRatChassis[],
  factions: Record<string, IRatEraFaction> = {},
): IRatSource => ({
  factions: [faction('IS'), faction('KID', ['IS'], []), faction('FOE', ['IS'])],
  eras: [{ year: 3000, factions, chassis: units }],
});

/** The table's shares in percent by unit id. */
function table(
  from: IRatSource,
  code: string,
  rating = 'C',
  year = 3000,
): Record<string, number> {
  const generator = createRatGenerator(from);
  const { units } = generator.generateTable(
    generator.getFaction(code)!,
    year,
    rating,
  );
  const total = units.reduce((sum, [, weight]) => sum + weight, 0);
  return Object.fromEntries(
    units.map(([unit, weight]) => [
      unit.id,
      Math.round((100 * weight) / total),
    ]),
  );
}

it("takes a parent's availability, and its rating system, for a faction without", () => {
  const from = source([chassis('a', 'IS:6'), chassis('b', 'IS:4,KID:8')]);
  // 2^(a/2): 8 to 4 for the parent, 8 to 16 for the faction's own value.
  expect(table(from, 'IS')).toEqual({ a: 67, b: 33 });
  expect(table(from, 'KID')).toEqual({ a: 33, b: 67 });
});

it('lowers "+" toward the worst rating and "-" toward the best', () => {
  const from = source([
    chassis('plus', 'IS:6+'),
    chassis('minus', 'IS:6-'),
    chassis('flat', 'IS:6'),
  ]);
  expect(table(from, 'IS', 'C')).toEqual({ plus: 25, minus: 25, flat: 50 });
  expect(table(from, 'IS', 'A')).toEqual({ plus: 44, minus: 11, flat: 44 });
});

it('leaves a chassis out before its start year', () => {
  const from = source([chassis('a', 'IS:6'), chassis('late', 'IS:6:3001')]);
  expect(table(from, 'IS', 'C', 3000)).toEqual({ a: 100 });
  expect(table(from, 'IS', 'C', 3001)).toEqual({ a: 50, late: 50 });
});

it('honours a zero against the parent, and drops support designs', () => {
  const from = source([
    chassis('a', 'IS:6'),
    chassis('none', 'IS:6,KID:0'),
    chassis('loader', 'IS:8', { roles: 'cargo,support' }),
    chassis('shunned', 'IS:6', { ofModel: 'General:8,KID:0' }),
  ]);
  expect(table(from, 'IS')).toEqual({ a: 33, none: 33, shunned: 33 });
  expect(table(from, 'KID')).toEqual({ a: 100 });
});

it("brings OmniMeks to the faction's percentage for its rating", () => {
  const from = source(
    [chassis('omni', 'IS:6', { omni: 'IS' }), chassis('plain', 'IS:6')],
    { IS: { pctOmni: [0, 0, 75, 90, 100] } },
  );
  expect(table(from, 'IS', 'C')).toEqual({ omni: 75, plain: 25 });
  expect(table(from, 'IS', 'B')).toEqual({ omni: 90, plain: 10 });
});

it("folds a salvage entry in as that faction's table", () => {
  const from = source(
    [chassis('a', 'IS:6,FOE:0'), chassis('taken', 'FOE:6,IS:0')],
    {
      IS: { salvagePct: 25, salvage: { FOE: 1 } },
    },
  );
  const generator = createRatGenerator(from);
  // Salvage is read from the table five years back.
  const shares = sharesOf(generator, generator.getFaction('IS')!, 3005);
  // 25 on top of 100 is drawn 20 times in 100.
  expect(shares.get('a')).toBeCloseTo(80);
  expect(shares.get('taken')).toBeCloseTo(20);
});

it('writes a rated table only where it differs from the ordinary one', () => {
  const { ordinary, rated } = buildFactionForces({
    commit: 'c',
    notice: [],
    source: source([
      chassis('plus', 'IS:6+,FOE:0'),
      chassis('flat', 'IS:6,FOE:6'),
    ]),
    factions: ['IS', 'KID', 'FOE'].map((code) => ({
      code,
      fallback: 'IS',
      leastRating: code === 'KID' ? 3 : 0,
    })),
    firstYear: 3000,
    design: (id) => [id, id, '', 50, 1000, 2900],
  });
  expect(Object.keys(ordinary.factions)).toEqual(['FOE', 'IS', 'KID']);
  // FOE fields the same at every rating, and C is the ordinary one.
  expect(rated.ratings.map((tables) => Object.keys(tables))).toEqual([
    ['IS'],
    ['IS'],
    [],
    ['IS', 'KID'],
    ['IS', 'KID'],
  ]);
});

it('leaves the general table empty, never pointing at itself', () => {
  const { ordinary } = buildFactionForces({
    commit: 'c',
    notice: [],
    source: source([chassis('one', 'FOE:6')]),
    factions: ['IS', 'KID'].map((code) => ({
      code,
      fallback: 'IS',
      leastRating: 0,
    })),
    firstYear: 3000,
    design: (id) => [id, id, '', 50, 1000, 2900],
  });
  expect(ordinary.factions).toEqual({ IS: [], KID: 'IS' });
});

it('draws tanks and VTOLs for the vehicles, but no trailer, train or boat', () => {
  const vehicle = (id: string, motionType: string, cruiseMP = 4) => ({
    unit: {
      id,
      chassis: id,
      model: '',
      tonnage: 50,
      techBase: 'INNER_SPHERE',
      year: 2900,
      path: id,
    },
    file: {
      engine: { type: 'ICE' },
      armor: { type: 'STANDARD' },
      motionType,
      movement: { cruiseMP },
      equipment: [],
    },
  });
  const all = [
    vehicle('Tank', 'Tracked'),
    vehicle('Copter', 'VTOL'),
    vehicle('Trailer', 'Wheeled', 0),
    vehicle('Boat', 'Naval'),
  ];
  const { match } = createUnitMatcher({
    catalog: all.map(({ unit }) => unit),
    nameChanges: '',
    readUnit: ({ id }) => all.find(({ unit }) => unit.id === id)!.file,
    introductory: new Set(),
    kind: 'Vehicle',
  });
  const chassisOf = (name: string, unitType: string) =>
    `<chassis name="${name}" unitType="${unitType}"><availability>IS:6</availability><model name=""><availability>IS:8</availability></model></chassis>`;
  const root = new DOMParser().parseFromString(
    `<ratgen><factions><faction key="IS"/></factions><units>${[
      chassisOf('Tank', 'Tank'),
      chassisOf('Copter', 'VTOL'),
      chassisOf('Trailer', 'Tank'),
      chassisOf('Boat', 'Tank'),
      chassisOf('Walker', 'Mek'),
    ].join('')}</units></ratgen>`,
    'text/xml',
  ).documentElement as Element;
  const generator = createRatGenerator({
    factions: [faction('IS')],
    eras: [readEra(3000, root, match, 'vehicles')],
  });
  const shares = sharesOf(generator, generator.getFaction('IS')!, 3000);
  expect(Object.fromEntries(shares)).toEqual({ Tank: 50, Copter: 50 });
});

it('draws infantry as the source has it, but none too heavy to carry', () => {
  const platoon = (id: string, tonnage: number, motionType = 'FOOT') => ({
    id,
    chassis: id,
    model: '',
    tonnage,
    techBase: 'INNER_SPHERE',
    year: 2900,
    path: motionType,
  });
  const { match } = createUnitMatcher({
    catalog: [
      platoon('Foot', 2.5),
      platoon('Guns', 30),
      platoon('Divers', 5, 'SUBMARINE'),
    ],
    nameChanges: '',
    readUnit: ({ path }) => ({
      unitType: 'Infantry',
      engine: { type: '' },
      armor: { type: '' },
      motionType: path,
      equipment: [{ id: 'rifle' }],
    }),
    introductory: new Set(),
    kind: 'Infantry',
    mostTons: 16,
  });
  const root = new DOMParser().parseFromString(
    `<ratgen><factions><faction key="IS"><pctSL>0,0,0,0,0</pctSL><pctClan>100,100,100,100,100</pctClan><weightDistribution era="3000" unitType="Mek">0,0,0,1</weightDistribution></faction></factions><units>${[
      'Foot',
      'Guns',
      'Divers',
    ]
      .map(
        (name) =>
          `<chassis name="${name}" unitType="Infantry"><availability>IS:6</availability><model name=""><availability>IS:8</availability></model></chassis>`,
      )
      .join('')}</units></ratgen>`,
    'text/xml',
  ).documentElement as Element;
  const era = readEra(3000, root, match, 'infantry');
  expect(era.factions).toEqual({ IS: {} });
  const generator = createRatGenerator(
    { factions: [faction('IS')], eras: [era] },
    TROOP_WEIGHTS,
  );
  const shares = sharesOf(generator, generator.getFaction('IS')!, 3000);
  expect(Object.fromEntries(shares)).toEqual({ Foot: 100 });
});

it('draws aerospace fighters by weight, and no conventional ones', () => {
  const craft = (id: string, tonnage: number, unitType: string) => ({
    id,
    chassis: id,
    model: '',
    tonnage,
    techBase: 'INNER_SPHERE',
    year: 2900,
    path: unitType,
  });
  const { match } = createUnitMatcher({
    catalog: [
      craft('Light', 45, 'Aerospace'),
      craft('Medium', 70, 'Aerospace'),
      craft('Jet', 30, 'Conventional Fighter'),
    ],
    nameChanges: '',
    readUnit: ({ path }) => ({
      unitType: path,
      engine: { type: 'XL' },
      armor: { type: 'FERRO_ALUMINUM' },
      motionType: 'AERODYNE',
      equipment: [],
    }),
    introductory: new Set(),
    kind: 'Aircraft',
  });
  const unit = (name: string, unitType: string) =>
    `<chassis name="${name}" unitType="${unitType}"><availability>IS:6</availability><model name=""><availability>IS:8</availability></model></chassis>`;
  const root = new DOMParser().parseFromString(
    `<ratgen><factions><faction key="IS"><pctOmni>50,50,50,50,50</pctOmni><weightDistribution era="3000" unitType="Mek">0,0,0,1</weightDistribution><weightDistribution era="3000" unitType="AeroSpaceFighter">1,3,1</weightDistribution></faction></factions><units>${unit('Light', 'AeroSpaceFighter')}${unit('Medium', 'AeroSpaceFighter')}${unit('Jet', 'Conventional Fighter')}</units></ratgen>`,
    'text/xml',
  ).documentElement as Element;
  const era = readEra(3000, root, match, 'aircraft');
  expect(era.factions).toEqual({ IS: { weightDistribution: [1, 3, 1] } });
  const generator = createRatGenerator(
    { factions: [faction('IS')], eras: [era] },
    AIRCRAFT_WEIGHTS,
  );
  const shares = sharesOf(generator, generator.getFaction('IS')!, 3000);
  const { Light: light = 0, Medium: medium = 0 } = Object.fromEntries(shares);
  expect([...shares.keys()].toSorted()).toEqual(['Light', 'Medium']);
  expect(medium / light).toBeCloseTo(3, 1);
});
