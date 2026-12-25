/** The port of the force generator's table, on a source small enough to sum. */
import { buildFactionForces, sharesOf } from '../build-faction-forces';
import {
  createRatGenerator,
  type IRatChassis,
  type IRatEraFaction,
  type IRatFaction,
  type IRatModel,
  type IRatSource,
} from '../rat-generator';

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
