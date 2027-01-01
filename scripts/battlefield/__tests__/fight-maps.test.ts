import {
  mapTypes,
  parseArgs,
  shareOf,
  table,
  typesOfPart,
} from '../fight-maps';

const map = (type: string, over: object = {}) => ({
  type,
  recipe: `mekmap1-${type}`,
  battles: 20,
  southWins: 10,
  northWins: 10,
  draws: 0,
  stopped: 0,
  turns: [8, 10, 12],
  atLimit: 2,
  firstHits: [2, 3, 4],
  units: 80,
  unmoved: 4,
  msPerBattle: 700,
  ...over,
});

it('takes every pair the generator can make', () => {
  const types = mapTypes().map(({ name }) => name);
  expect(types).toContain('plain none');
  expect(types).toContain('hills frozen_lake');
  expect(types).toContain('valley dry_bed');
  expect(types).not.toContain('valley none');
  expect(new Set(types).size).toBe(types.length);
});

it('gives each part its own maps, and together all of them', () => {
  const all = typesOfPart(mapTypes(), 10, { part: 1, of: 1 });
  const parts = [1, 2, 3].flatMap((part) =>
    typesOfPart(mapTypes(), 10, { part, of: 3 }),
  );
  expect(all).toHaveLength(mapTypes().length * 10);
  expect(parts).toHaveLength(all.length);
  expect(new Set(parts.map((one) => `${one.type.name} ${one.seed}`)).size).toBe(
    all.length,
  );
});

it('reads its options and refuses others', () => {
  expect(
    parseArgs(['--part', '2/8', '--maps', '2', '--battles', '20']),
  ).toEqual({
    part: { part: 2, of: 8 },
    maps: 2,
    battles: 20,
    radius: 12,
    sum: [],
  });
  expect(() => parseArgs(['--battles', '3'])).toThrow('--battles');
  expect(() => parseArgs(['--part', '9/8'])).toThrow('--part');
});

it('gives the better end its share of the decided battles', () => {
  expect(shareOf({ southWins: 6, northWins: 14 })).toBe(0.7);
  expect(shareOf({ southWins: 0, northWins: 0 })).toBe(0);
});

it('sums each type and names the maps to look at', () => {
  const text = table([
    map('plain none'),
    map('plain none', { southWins: 16, northWins: 4, recipe: 'mekmap1-one' }),
    map('hills none', { unmoved: 40, recipe: 'mekmap1-still' }),
  ]);
  expect(text).toContain(
    'plain none | 2 | 26/14/0 | 1 | 10% | 10 | 3 | 5% | 700',
  );
  expect(text).toContain('1 of 3 maps at 60% or more: mekmap1-one');
  expect(text).toContain(
    'Units stand still (a quarter or more): mekmap1-still',
  );
});
