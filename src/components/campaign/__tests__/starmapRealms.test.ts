import { loadStarMap } from '@/lib/starmap/starMap';

import type { IStarmapDisplaySystem } from '../StarmapDisplay.model';

import { realmsOf, type IRealm, type IRealmLoop } from '../starmapRealms';

const system = (
  id: string,
  x: number,
  y: number,
  owners: Readonly<Record<string, string>>,
): IStarmapDisplaySystem => ({
  id,
  name: id,
  position: { x, y },
  faction: Object.keys(owners).join(' / '),
  color: Object.values(owners)[0],
  ownerColors: Object.values(owners),
});
const RED = { Red: '#ff0000' };
const BLUE = { Blue: '#0000ff' };

/** Area inside the outlines, holes taken off. */
const area = (loops: readonly IRealmLoop[]): number =>
  loops.reduce((total, { points }) => {
    let sum = 0;
    for (let at = 0; at < points.length; at += 2) {
      const next = (at + 2) % points.length;
      sum += points[at] * points[next + 1] - points[next] * points[at + 1];
    }
    return total + sum / 2;
  }, 0);

/** A tight grid of systems, those left of `split` red and the rest blue. */
const grid = (split: number): IStarmapDisplaySystem[] =>
  Array.from({ length: 64 }, (_, index) => {
    const column = index % 8;
    const row = Math.floor(index / 8);
    return system(
      `s${index}`,
      column * 14 + (row % 3),
      row * 14 + (column % 2),
      column < split ? RED : BLUE,
    );
  });

const only = (realms: readonly IRealm[]): IRealm => {
  expect(realms).toHaveLength(1);
  return realms[0];
};

describe('realmsOf', () => {
  it('draws one outline around systems that lie close together', () => {
    expect(only(realmsOf(grid(8))).loops).toHaveLength(1);
  });

  it('splits the land between two realms without a gap or an overlap', () => {
    const [red, blue] = realmsOf(grid(4));
    expect([red, blue].map(({ loops }) => loops.length)).toEqual([1, 1]);
    const whole = area(only(realmsOf(grid(8))).loops);
    expect(area(red.loops) + area(blue.loops)).toBeCloseTo(whole, 0);
  });

  it('joins land across negative and positive grid edges in both directions', () => {
    const pair = [
      system('a', -30.25, -0.25, RED),
      system('b', -29.75, 0.25, BLUE),
    ];
    const [red, blue] = realmsOf(pair);
    const joined = only(realmsOf([pair[0], system('b', -29.75, 0.25, RED)]));
    expect(joined.loops).toHaveLength(1);
    expect(area(red.loops) + area(blue.loops)).toBeCloseTo(
      area(joined.loops),
      5,
    );
    expect(area(red.loops)).toBeCloseTo(area(blue.loops), 5);
  });

  it('keeps systems a full jump apart separate even when two owners share a location', () => {
    const left = system('left', -30, 0, BLUE);
    const right = system('right', 0, 0, BLUE);
    const both = realmsOf([system('old', -30, -0, RED), right, left]);
    expect(both).toEqual(realmsOf([left, right]));
    expect(only(both).loops).toHaveLength(2);
  });

  it.each([8, 16, 20, 24, 25])(
    'keeps systems at opposite ends of the map apart (2^%i rows to a column)',
    (bits) => {
      // Their corners would share a number if a column held only 2^bits rows.
      const apart = 2 ** 25 * 1e-4;
      const south = system('south', 0, apart / 2, RED);
      const north = system('north', apart / 2 ** bits, -apart / 2, RED);
      const loopsOf = (...systems: IStarmapDisplaySystem[]) =>
        only(realmsOf(systems)).loops;
      expect(loopsOf(south, north)).toEqual([
        ...loopsOf(south),
        ...loopsOf(north),
      ]);
    },
  );

  it.each([2822, 3025, 3052, 3145])(
    'closes every outline of the real map in %i',
    async (year) => {
      const map = await loadStarMap();
      const systems = map.systemsOn(new Date(Date.UTC(year, 0, 1)));
      // An outline that was not joined properly has a side across the map.
      const longest = Math.max(
        ...realmsOf(systems).flatMap(({ loops }) =>
          loops.flatMap(({ points }) =>
            points.flatMap((x, at) => {
              if (at % 2 === 1) return [];
              const next = (at + 2) % points.length;
              const y = points[at + 1];
              return [Math.hypot(points[next] - x, points[next + 1] - y)];
            }),
          ),
        ),
      );
      expect(longest).toBeLessThanOrEqual(30);
    },
  );

  it('gives each owner of a disputed system a share of its land', () => {
    const disputed = system('d', 0, 0, { ...RED, ...BLUE });
    const { colors, loops, stripes } = only(realmsOf([disputed]));
    expect(colors).toEqual(['#ff0000', '#0000ff']);
    const [first, second] = stripes.map(area);
    expect(first).toBeGreaterThan(area(loops) / 3);
    expect(second).toBeGreaterThan(area(loops) / 3);
    expect(first + second).toBeCloseTo(area(loops), 3);
  });

  it('gives abandoned systems no land and works a list out once', () => {
    const systems = [{ ...system('a', 0, 0, RED), isAbandoned: true }];
    expect(realmsOf(systems)).toEqual([]);
    expect(realmsOf(systems)).toBe(realmsOf(systems));
  });
});
