import type { BattlefieldRadius } from '@/types/battlefield/Battlefield';
/** The crater field of a world without air. */
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { identitySeed } from '@/utils/gameplay/identitySeed';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

import { boardOf } from '../board';
import { crossingGround } from '../crossing';
import { type IBattlefieldDraft, DRY, hexesOf, parts } from '../draft';
import { generateBattlefield } from '../generate';
import { makeGround } from '../ground';
import { guaranteeFaults } from '../guarantees';
import { mainGround } from '../lanes';
import { TRIAL_SITES } from '../trialSites';

const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
/** Read at run time, so that a missing site fails a test and not the file. */
const site = (): ISiteProfile => TRIAL_SITES.crater_field!.none!;

const make = (
  seed: number,
  radius: number,
  asked = site(),
): IBattlefieldDraft =>
  makeGround(asked, hexagonOf(radius), new SeededRandom(seed));

const made = new Map<number, ReturnType<typeof finishedOf>>();
const finishedOf = (radius: number) =>
  SEEDS.map((seed) =>
    generateBattlefield({
      site: site(),
      seed,
      radius: radius as BattlefieldRadius,
    }),
  );
/** The finished maps of seeds 1 to 40, made once for the tests that read them. */
const mapsOf = (radius: number) => {
  const known = made.get(radius) ?? finishedOf(radius);
  made.set(radius, known);
  return known;
};

/** The levels of a finished map by board index, or nothing without a map. */
const levelsOf = (radius: number, seed: number): number[] => {
  const result = mapsOf(radius)[seed - 1]!;
  if (!result.ok) throw new Error(`seed ${seed} has no map`);
  return result.battlefield.hexes.map((hex) => hex.elevation);
};

/**
 * Groups of touching hexes that have no lower hex beside them and at least one
 * higher: the card's hollows, as the prototype counted them.
 */
const hollowsOf = (radius: number, levels: readonly number[]): number[][] => {
  const board = boardOf(hexagonOf(radius));
  return parts(
    board,
    (i) =>
      board.near[i]!.every((n) => levels[n]! >= levels[i]!) &&
      board.near[i]!.some((n) => levels[n]! > levels[i]!),
  );
};
const hollows = (radius: number, levels: readonly number[]): number =>
  hollowsOf(radius, levels).length;

const twoLevelSteps = (radius: number, levels: readonly number[]): number => {
  const { near } = boardOf(hexagonOf(radius));
  let count = 0;
  near.forEach((beside, i) => {
    for (const n of beside)
      if (n > i && Math.abs(levels[n]! - levels[i]!) >= 2) count++;
  });
  return count;
};

describe.each(SUPPORTED_MAP_RADII)('crater field, radius %i', (radius) => {
  it('grows nothing and holds no water, whatever the site asks', () => {
    const lush: ISiteProfile = {
      ...site(),
      plants: 'jungle',
      vegetation: 0.5,
      water: 'lake',
    };
    const river: ISiteProfile = { ...lush, water: 'river', plants: 'woods' };
    for (const asked of [lush, river])
      for (const seed of SEEDS) {
        const draft = make(seed, radius, asked);
        expect(draft.woods.some((w) => w > 0)).toBe(false);
        expect(draft.depth.every((d) => d === DRY)).toBe(true);
        expect(
          hexesOf(draft).flatMap((hex) => hex.features.map((f) => f.type)),
        ).not.toContain(TerrainType.Water);
      }
  });

  if (radius >= 8) {
    it('has at least 5 hollows on every map', () => {
      const fewest = Math.min(
        ...SEEDS.map((seed) => hollows(radius, levelsOf(radius, seed))),
      );
      expect(fewest).toBeGreaterThanOrEqual(5);
    });

    it('has at least 20 steps of two levels on every map', () => {
      const fewest = Math.min(
        ...SEEDS.map((seed) => twoLevelSteps(radius, levelsOf(radius, seed))),
      );
      expect(fewest).toBeGreaterThanOrEqual(20);
    });
  }

  it('meets the guarantees on every map', () => {
    mapsOf(radius).forEach((result, at) => {
      const faults = result.ok
        ? guaranteeFaults(result.battlefield.hexes, hexagonOf(radius))
        : result.faults;
      expect({ seed: at + 1, faults }).toEqual({ seed: at + 1, faults: [] });
    });
  });
});

// Each rimmed crater has a slide. Without them wheels are shut out of 24 of
// these 455 floors, with them of 4 of 486.
it('lets wheels in and out of nearly every large floor, at radius 17', () => {
  const board = boardOf(hexagonOf(17));
  let floors = 0;
  let shut = 0;
  for (const seed of SEEDS) {
    const result = mapsOf(17)[seed - 1]!;
    if (!result.ok) throw new Error(`seed ${seed} has no map`);
    const levels = levelsOf(17, seed);
    const { steps } = crossingGround(result.battlefield.hexes, hexagonOf(17))
      .moves.wheeled;
    const main = mainGround(board, steps);
    for (const floor of hollowsOf(17, levels))
      if (floor.length >= 7) {
        floors += 1;
        if (!floor.some((i) => main.has(i))) shut += 1;
      }
  }
  expect(floors).toBeGreaterThanOrEqual(300);
  expect(shut / floors).toBeLessThanOrEqual(0.02);
});

/**
 * What makes a crater field: much of the ground lies well below ground close
 * by, and much of it is a ridge, lower on two opposite sides, which is what a
 * rim is. Means of 40 seeds; ten such runs, 400 seeds, gave 0.146 to 0.154 of
 * ridge and 0.47 to 0.52 sunk. Without rims the ridge is 0.06, without craters
 * both are 0.
 */
describe('crater field, on average, at radius 12', () => {
  const share = (is: (levels: readonly number[], i: number) => boolean) => {
    const { count } = boardOf(hexagonOf(12));
    return (
      SEEDS.reduce((sum, seed) => {
        const levels = levelsOf(12, seed);
        return sum + levels.filter((_, i) => is(levels, i)).length / count;
      }, 0) / SEEDS.length
    );
  };

  it('has ringed craters', () => {
    const { beside } = boardOf(hexagonOf(12));
    const ridge = share((levels, i) => {
      const lower = (k: number) => {
        const n = beside[i * 6 + k]!;
        return n >= 0 && levels[n]! < levels[i]!;
      };
      return [0, 1, 2].some((k) => lower(k) && lower(k + 3));
    });
    expect(ridge).toBeGreaterThanOrEqual(0.12);
    expect(ridge).toBeLessThanOrEqual(0.18);
  });

  it('has much ground two levels below ground close by', () => {
    const board = boardOf(hexagonOf(12));
    const sunk = share((levels, i) => {
      let reach = new Set([i]);
      for (let step = 0; step < 3; step++)
        reach = new Set(
          Array.from(reach).flatMap((at) => [at, ...board.near[at]!]),
        );
      return Array.from(reach).some((n) => levels[n]! - levels[i]! >= 2);
    });
    expect(sunk).toBeGreaterThanOrEqual(0.42);
    expect(sunk).toBeLessThanOrEqual(0.56);
  });
});

/**
 * Whether a map has a crater the edge has not cut: level ground of 5 hexes or
 * more off the edge, with ground two levels higher within 4 hexes of its middle
 * in at least 5 of the 6 directions.
 */
const hasWholeCrater = (radius: number, levels: readonly number[]): boolean => {
  const { u, v, near, beside } = boardOf(hexagonOf(radius));
  return Array.from(new Set(levels)).some((level) =>
    parts(boardOf(hexagonOf(radius)), (i) => levels[i] === level).some(
      (floor) => {
        if (floor.length < 5 || floor.some((i) => near[i]!.length < 6))
          return false;
        const mean = (of: ArrayLike<number>) =>
          floor.reduce((sum, i) => sum + of[i]!, 0) / floor.length;
        const [x, y] = [mean(u), mean(v)];
        const off = (i: number) => (u[i]! - x) ** 2 + (v[i]! - y) ** 2;
        const middle = floor.reduce((a, b) => (off(b) < off(a) ? b : a));
        const walled = [0, 1, 2, 3, 4, 5].filter((way) => {
          let at = middle;
          for (let step = 0; step < 4; step++) {
            at = beside[at * 6 + way]!;
            if (at < 0) return false;
            if (levels[at]! >= level + 2) return true;
          }
          return false;
        });
        return walled.length >= 5;
      },
    ),
  );
};

// With the first large crater placed as on a large map, 56% of the maps of
// radius 5 and 20% of radius 8 have none; with it held in, 2%.
it.each([5, 8] as const)(
  'has a whole crater on nearly every map of radius %i',
  (radius) => {
    let without = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const result = generateBattlefield({ site: site(), seed, radius });
      if (!result.ok) throw new Error(`seed ${seed} has no map`);
      const levels = result.battlefield.hexes.map((hex) => hex.elevation);
      if (!hasWholeCrater(radius, levels)) without += 1;
    }
    expect(without).toBeLessThanOrEqual(12);
  },
);

/** The site's relief deepens the large craters, as well as the noise between. */
it('cuts large craters deeper on high ground and shallower on low', () => {
  const span = (relief: number) =>
    SEEDS.reduce((sum, seed) => {
      const { height } = make(seed, 12, { ...site(), relief });
      return sum + Math.max(...height) - Math.min(...height);
    }, 0) / SEEDS.length;
  const usual = span(0.35);
  expect(usual - span(0.15)).toBeGreaterThanOrEqual(0.7);
  expect(span(0.55) - usual).toBeGreaterThanOrEqual(0.7);
});

it.each([
  [8, [685182416, 2107244582]],
  [12, [1514417301, 2219808935]],
] as const)('makes the pinned maps at radius %i', (radius, hashes) => {
  expect(
    [1, 2].map((seed) => {
      const result = generateBattlefield({ site: site(), seed, radius });
      return identitySeed(
        JSON.stringify(result.ok ? result.battlefield.hexes : result.faults),
      );
    }),
  ).toEqual(hashes);
});
