/** The coast and the islands: the two landforms with a sea. */
import type { BattlefieldRadius } from '@/types/battlefield/Battlefield';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { type IHexTerrain, TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { identitySeed } from '@/utils/gameplay/identitySeed';

import { spreadFrom } from '../board';
import { siteProfile } from '../climate';
import { CLIMATE_TABLE } from '../climateTable';
import {
  type IBattlefieldDraft,
  DRY,
  isStart,
  parts,
  range,
  wetHexes,
} from '../draft';
import { generateBattlefield } from '../generate';
import { GENERATOR_VERSION } from '../generatorVersion';
import { makeGround } from '../ground';
import { guaranteeFaults } from '../guarantees';
import { LEAST_RADIUS } from '../pairs';
import { readRecipe, recipeText } from '../recipe';
import { waterFaults } from '../water';
import { TRIAL_SITES } from './trialSites';

const SEEDS = range(40).map((i) => i + 1);
const COAST_RADII = [8, 12, 17] as const;
const ISLAND_RADII = [8, 12, 17] as const;

const coastSite = (): ISiteProfile => TRIAL_SITES.coast!.sea!;
const islandSite = (): ISiteProfile => TRIAL_SITES.islands!.sea!;

const make = (
  site: ISiteProfile,
  seed: number,
  radius: number,
): IBattlefieldDraft =>
  makeGround(site, hexagonOf(radius), new SeededRandom(seed));

const made = new Map<string, IBattlefieldDraft[]>();
/** The ground of seeds 1 to 40, made once for the tests that only read. */
const mapsOf = (
  on: 'coast' | 'islands',
  radius: number,
): IBattlefieldDraft[] => {
  const key = `${on} ${radius}`;
  const site = on === 'coast' ? coastSite() : islandSite();
  const known = made.get(key) ?? SEEDS.map((s) => make(site, s, radius));
  made.set(key, known);
  return known;
};

const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

const seaParts = (d: IBattlefieldDraft) =>
  parts(d.board, (i) => d.depth[i] !== DRY);
const landParts = (d: IBattlefieldDraft) =>
  parts(d.board, (i) => d.depth[i] === DRY);
const hexes = (d: IBattlefieldDraft) => range(d.board.count);

describe.each(COAST_RADII)('a coast of radius %i', (radius) => {
  it('has one sea at the edge of the map and one body of land', () => {
    for (const d of mapsOf('coast', radius)) {
      const sea = seaParts(d);
      expect(sea).toHaveLength(1);
      expect(sea[0]!.some((i) => d.board.onEdge[i])).toBe(true);
      expect(landParts(d)).toHaveLength(1);
      expect(waterFaults(d)).toEqual([]);
    }
  });
});

describe.each([
  ['coast', COAST_RADII],
  ['islands', ISLAND_RADII],
] as const)('the sea of %s', (on, radii) => {
  it.each(radii)('is graded from the shore, radius %i', (radius) => {
    for (const { board, depth } of mapsOf(on, radius))
      for (let i = 0; i < board.count; i++) {
        if (depth[i] === DRY) continue;
        expect(depth[i]).toBeGreaterThanOrEqual(1);
        expect(depth[i]).toBeLessThanOrEqual(4);
        for (const n of board.near[i]!)
          if (depth[n] === DRY) expect(depth[i]).toBe(1);
          else expect(Math.abs(depth[n]! - depth[i]!)).toBeLessThanOrEqual(1);
      }
  });

  it.each(radii)('has no body of water under 6, radius %i', (radius) => {
    const small = mapsOf(on, radius).flatMap((d) =>
      seaParts(d).filter((part) => part.length < 6),
    );
    expect(small).toEqual([]);
  });

  it.each(radii)('keeps sand to 2 hexes of water, radius %i', (radius) => {
    for (const d of mapsOf(on, radius)) {
      const { gap } = spreadFrom(d.board, wetHexes(d));
      const sand = hexes(d).filter((i) => d.ground[i] === TerrainType.Sand);
      expect(sand.length).toBeGreaterThan(0);
      expect(sand.filter((i) => gap[i]! > 2)).toEqual([]);
    }
  });
});

describe.each(ISLAND_RADII)('islands of radius %i', (radius) => {
  it('are a third water or more', () => {
    for (const d of mapsOf('islands', radius))
      expect(wetHexes(d).length).toBeGreaterThanOrEqual(d.board.count / 3);
  });

  it('keep 6 dry hexes on each start row', () => {
    for (const d of mapsOf('islands', radius))
      for (const side of [1, -1])
        expect(
          hexes(d).filter(
            (i) => isStart(d.board, i, side) && d.depth[i] === DRY,
          ).length,
        ).toBeGreaterThanOrEqual(6);
  });

  it('have no jungle on a start hex', () => {
    for (const d of mapsOf('islands', radius))
      expect(
        hexes(d).filter((i) => isStart(d.board, i) && d.woods[i] > 0),
      ).toEqual([]);
  });
});

it.each([
  ['coast', coastSite, 'A coast needs a map of radius 8 or more.'],
  ['islands', islandSite, 'Islands need a map of radius 8 or more.'],
] as const)('makes no %s below radius 8, and says why', (_, siteOf, why) => {
  expect(LEAST_RADIUS).toEqual({ coast: 8, islands: 8, mountains: 8 });
  const site = siteOf();
  expect(generateBattlefield({ site, seed: 1, radius: 5 })).toMatchObject({
    ok: false,
    faults: [{ text: why }],
  });
  const recipe = {
    site,
    seed: 3,
    radius: 5,
    generatorVersion: GENERATOR_VERSION,
  } as const;
  expect(readRecipe(recipeText(recipe))).toEqual({ error: why });
});

it.each([
  ['coast', COAST_RADII],
  ['islands', ISLAND_RADII],
] as const)('makes maps of every %s without a fault', (on, radii) => {
  const site = on === 'coast' ? coastSite() : islandSite();
  for (const radius of radii)
    for (const seed of SEEDS) {
      const result = generateBattlefield({ site, seed, radius });
      const faults = result.ok
        ? guaranteeFaults(result.battlefield.hexes, hexagonOf(radius))
        : result.faults;
      expect({ radius, seed, faults }).toEqual({ radius, seed, faults: [] });
    }
});

// A battle may start its sides elsewhere: hidden forces do.
it('lays the islands under the rows the battle asks for', () => {
  const rows = { north: -11, south: 11 };
  const under = SEEDS.map((seed) => {
    const d = makeGround(
      islandSite(),
      hexagonOf(12),
      new SeededRandom(seed),
      rows,
    );
    const onRows = hexes(d).filter((i) => Math.abs(d.board.r[i]!) === 11);
    return onRows.filter((i) => d.depth[i] === DRY).length / onRows.length;
  });
  // Share of those rows that is dry: 0.82 to 0.87 in ten runs of 40, and only
  // 0.66 to 0.68 where the islands lie under the usual rows.
  expect(mean(under)).toBeGreaterThanOrEqual(0.75);
});

// No map of seeds 1 to 40 is warned about cover or height on one side.
it.each([
  ['coast', coastSite],
  ['islands', islandSite],
] as const)('leaves neither side the better shore of a %s', (_, siteOf) => {
  const warned = SEEDS.flatMap((seed) => {
    const result = generateBattlefield({ site: siteOf(), seed, radius: 12 });
    if (!result.ok) return [seed];
    const { warnings } = result.battlefield;
    return warnings.includes('coverDifference') ||
      warnings.includes('heightDifference')
      ? [seed]
      : [];
  });
  expect(warned).toEqual([]);
});

/** Share of all hexes under water. */
const waterShare = (d: IBattlefieldDraft): number =>
  wetHexes(d).length / d.board.count;

/** Sea hexes in each row, from north to south. */
const seaByRow = (d: IBattlefieldDraft): number[] => {
  const rows = new Array<number>(d.board.radius * 2 + 1).fill(0);
  for (const i of wetHexes(d)) rows[d.board.r[i]! + d.board.radius]!++;
  return rows;
};

/** The side of the map the sea is on: the mean `u` of its hexes. */
const seaSide = (d: IBattlefieldDraft): number =>
  Math.sign(mean(wetHexes(d).map((i) => d.board.u[i]!)));

/**
 * Hexes between the straightest and the most bent coastline: how far the
 * shore's distance from the far flank swings around the line through it.
 */
const swing = (d: IBattlefieldDraft): number => {
  const { board, depth } = d;
  const side = seaSide(d);
  const reach: [number, number][] = [];
  for (let r = -board.radius + 2; r <= board.radius - 2; r++) {
    // The farthest dry hex toward the sea in this row, in plane units.
    const dry = hexes(d).filter((i) => board.r[i] === r && depth[i] === DRY);
    if (dry.length > 0)
      reach.push([r, Math.max(...dry.map((i) => side * board.u[i]!))]);
  }
  const mr = mean(reach.map(([r]) => r));
  const mx = mean(reach.map(([, x]) => x));
  const slope =
    reach.reduce((s, [r, x]) => s + (r - mr) * (x - mx), 0) /
    reach.reduce((s, [r]) => s + (r - mr) * (r - mr), 0);
  const off = reach.map(([r, x]) => x - mx - slope * (r - mr));
  return Math.max(...off) - Math.min(...off);
};

/** Whether the sand of each half is at least a quarter of all of it. */
const sharesBeach = (d: IBattlefieldDraft): boolean => {
  const sand = hexes(d).filter((i) => d.ground[i] === TerrainType.Sand);
  return [1, -1].every(
    (side) =>
      sand.filter((i) => Math.sign(d.board.r[i]!) === side).length >=
      sand.length / 4,
  );
};

/** Land of the largest island over all land. */
const largestIsland = (d: IBattlefieldDraft): number => {
  const sizes = landParts(d).map((part) => part.length);
  return Math.max(...sizes) / sizes.reduce((sum, n) => sum + n, 0);
};

const dryOf = (d: IBattlefieldDraft) =>
  hexes(d).filter((i) => d.depth[i] === DRY);
const meanLevel = (d: IBattlefieldDraft, of: readonly number[]) =>
  mean(of.map((i) => d.level[i]!));

/** Mean level of the dry hexes 4 or more from the sea. */
const inlandHeight = (d: IBattlefieldDraft): number => {
  const { gap } = spreadFrom(d.board, wetHexes(d));
  return meanLevel(
    d,
    dryOf(d).filter((i) => gap[i]! >= 4),
  );
};

/** Whether some dry hex stands 3 levels or more above a neighbour. */
const hasCliff = (d: IBattlefieldDraft): boolean =>
  dryOf(d).some((i) =>
    d.board.near[i]!.some((n) => d.level[i]! - d.level[n]! >= 3),
  );

const topLevel = (d: IBattlefieldDraft): number =>
  Math.max(...dryOf(d).map((i) => d.level[i]!));

/** Levels the stepping stones stand above the hexes beside the sea. */
const stoneRise = (d: IBattlefieldDraft): number => {
  const dry = dryOf(d);
  const shore = dry.filter((i) =>
    d.board.near[i]!.some((n) => d.depth[n] !== DRY),
  );
  const stones = dry.filter((i) => d.grove.has(i));
  return meanLevel(d, stones) - meanLevel(d, shore);
};

const isFord = (hex: IHexTerrain): boolean =>
  hex.features.some((f) => f.type === TerrainType.Water && f.level === 0);

/*
 * What makes each kind of map what it is, as the mean of 40 seeds at radius 12.
 * The limits come from 400 seeds (the means of ten runs of 40), widened a
 * little. A landform that loses its shape leaves them.
 */
describe('on average, at radius 12', () => {
  const coasts = () => mapsOf('coast', 12);
  const isles = () => mapsOf('islands', 12);
  const within = (value: number, [low, high]: readonly [number, number]) => {
    expect(value).toBeGreaterThanOrEqual(low);
    expect(value).toBeLessThanOrEqual(high);
  };

  // 40-seed means of the share: 0.25 to 0.30.
  it('a coast has its sea on one flank, not across the field', () => {
    within(mean(coasts().map(waterShare)), [0.23, 0.33]);
    for (const d of coasts()) {
      const side = seaSide(d);
      const wet = wetHexes(d);
      const near = wet.filter((i) => d.board.u[i]! * side > 0).length;
      // Bays reach past the middle: of 400 seeds the least is 0.875.
      expect(near / wet.length).toBeGreaterThanOrEqual(0.85);
    }
  });

  it('coasts lie on either flank', () => {
    within(coasts().filter((d) => seaSide(d) > 0).length / 40, [0.3, 0.7]);
  });

  // Means 4.6 to 5.2 hexes; 13 to 33 in 100 swing under 3.5, 15 to 38 over 6.
  it('coasts have bays and headlands, some slight and some deep', () => {
    const swings = coasts().map(swing);
    within(mean(swings), [4.2, 5.8]);
    within(swings.filter((s) => s < 3.5).length / 40, [0.08, 0.4]);
    within(swings.filter((s) => s > 6).length / 40, [0.1, 0.45]);
  });

  // 77 to 98 in 100 of 40 seeds.
  it('most coasts give each side a part of the beach', () => {
    within(coasts().filter(sharesBeach).length / 40, [0.72, 1]);
  });

  // Means: water 0.48 to 0.51, islands 4.2 to 5.0, the largest 0.46 to 0.53.
  it('islands are sea with several islands', () => {
    within(mean(isles().map(waterShare)), [0.46, 0.54]);
    within(mean(isles().map((d) => landParts(d).length)), [3.8, 5.4]);
    within(mean(isles().map(largestIsland)), [0.42, 0.58]);
  });

  // Of 1000 seeds 11 in 100 at radius 12 have a dry way from one start row to
  // the other.
  it.each([12, 17])(
    'islands of radius %i mostly keep the two sides apart by water',
    (radius) => {
      const joined = mapsOf('islands', radius).filter((d) =>
        landParts(d).some((part) =>
          [1, -1].every((side) => part.some((i) => isStart(d.board, i, side))),
        ),
      );
      expect(joined.length / 40).toBeLessThanOrEqual(0.25);
    },
  );

  // 40-seed means: 1.98 to 2.18 levels, and 0.60 to 0.88 of coasts.
  it('a coast rises inland and often ends in a cliff', () => {
    within(mean(coasts().map(inlandHeight)), [1.9, 2.3]);
    within(coasts().filter(hasCliff).length / 40, [0.55, 0.92]);
  });

  // 40-seed means: 3.23 to 3.43 levels, and the stones 0.29 to 0.34 above.
  it('islands rise high, the stepping stones above the shore', () => {
    within(mean(isles().map(topLevel)), [3.1, 3.55]);
    within(mean(isles().map(stoneRise)), [0.25, 0.4]);
  });

  // 40-seed means 4.2 to 5.3 ford hexes, and 1 map in 400 with a third way
  // for wheels. Were sea crossed like a river: 10 and nearly every map.
  it('islands are joined by few, short fords', () => {
    const fords: number[] = [];
    let third = 0;
    for (const seed of SEEDS) {
      const result = generateBattlefield({
        site: islandSite(),
        seed,
        radius: 12,
      });
      if (!result.ok) throw new Error(`No map for seed ${seed}`);
      const { hexes: made, figures } = result.battlefield;
      fords.push(made.filter(isFord).length);
      if (figures.routes.wheeled > 2) third++;
    }
    within(mean(fords), [3.8, 5.8]);
    expect(third).toBeLessThanOrEqual(2);
  });

  it('islands give each side a part of the beach', () => {
    within(isles().filter(sharesBeach).length / 40, [0.9, 1]);
  });

  // Jungle left out of the start rows alone makes a ruled lane through it: the
  // rows beside them are thinned in places, so the edge is ragged.
  it('the jungle thins unevenly toward a start row', () => {
    const share = (from: number, to: number) => {
      let dry = 0;
      let jungle = 0;
      for (const d of isles())
        for (const i of hexes(d)) {
          const gap = Math.abs(Math.abs(d.board.r[i]!) - 5);
          // Sand by the shore grows none, so only bare soil counts.
          if (d.depth[i] !== DRY || d.ground[i] !== undefined) continue;
          if (gap < from || gap > to) continue;
          dry++;
          if (d.woods[i] > 0) jungle++;
        }
      return jungle / dry;
    };
    // Over 40 seeds 0.31 of the far rows' share at most; unthinned 0.52.
    expect(share(1, 1)).toBeLessThanOrEqual(share(3, 9) * 0.4);
    expect(share(1, 1)).toBeGreaterThan(0.05);
  });
});

// Nothing is released, so a step that changes these maps on purpose updates the
// hashes and says why.
it.each([
  ['coast', 8, [4038972461, 3027863184]],
  ['coast', 12, [1247224628, 44054176]],
  ['islands', 8, [4037608530, 4083735169]],
  ['islands', 12, [773836839, 3545750510]],
] as const)('makes the pinned maps: %s, radius %i', (on, radius, hashes) => {
  expect(
    [1, 2].map((seed) => {
      const site = on === 'coast' ? coastSite() : islandSite();
      const result = generateBattlefield({
        site,
        seed,
        radius: radius as BattlefieldRadius,
      });
      return identitySeed(
        JSON.stringify(result.ok ? result.battlefield.hexes : result.faults),
      );
    }),
  ).toEqual(hashes);
});

// The tables of the climates say nothing of a shore.
it.each(['temperate', 'tropical', 'cold', 'desert'] as const)(
  'lays beaches on the shores of a %s climate',
  (climate) => {
    for (const landform of ['coast', 'islands'] as const) {
      if (climate === 'desert' && landform === 'islands') continue;
      const { groundCover } = siteProfile(
        undefined,
        1,
        { climate, landform },
        12,
      );
      const sand = groundCover.filter((c) => c.terrain === TerrainType.Sand);
      expect(sand).toHaveLength(1);
      expect(sand[0]!.share).toBeGreaterThanOrEqual(0.16);
    }
    const { groundCover } = siteProfile(
      undefined,
      1,
      { climate, landform: 'plain' },
      12,
    );
    expect(groundCover).toBe(CLIMATE_TABLE[climate].ground);
  },
);
