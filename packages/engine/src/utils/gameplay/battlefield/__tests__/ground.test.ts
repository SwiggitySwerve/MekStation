import type { ISiteProfile } from '@/types/battlefield/SiteProfile';
import type { Landform } from '@/types/battlefield/SiteProfile';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { identitySeed } from '@/utils/gameplay/identitySeed';

import { coordOf, spreadFrom } from '../board';
import {
  type IBattlefieldDraft,
  DRY,
  hexesOf,
  isStart,
  newDraft,
  parts,
  wetHexes,
} from '../draft';
import { makeGround } from '../ground';
import { settle } from '../slopes';
import { TRIAL_SITES } from '../trialSites';
import { waterFaults } from '../water';

const SITE: ISiteProfile = TRIAL_SITES.valley!.river!;
const RADII = [5, 8, 12, 17];
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

const make = (seed: number, radius: number): IBattlefieldDraft =>
  makeGround(SITE, hexagonOf(radius), new SeededRandom(seed));

const made = new Map<number, IBattlefieldDraft[]>();

/** The maps of seeds 1 to 40 at a radius, made once for the tests that only read. */
const mapsOf = (radius: number): IBattlefieldDraft[] => {
  const known = made.get(radius) ?? SEEDS.map((seed) => make(seed, radius));
  made.set(radius, known);
  return known;
};

const indexes = (draft: IBattlefieldDraft): number[] =>
  Array.from({ length: draft.board.count }, (_, i) => i);

/** Hexes higher above a neighbour than their limit, banks of water aside. */
const tooSteep = (draft: IBattlefieldDraft): number[] => {
  const { board, level, limit, depth } = draft;
  return indexes(draft).filter((i) => {
    const bank = board.near[i]!.some(
      (n) => depth[n] !== DRY && level[i]! <= level[n]!,
    );
    return (
      !bank && board.near[i]!.some((n) => level[i]! - level[n]! > limit[i]!)
    );
  });
};

/** Whether some ford touches dry ground on two sides that water keeps apart. */
const hasCrossing = (draft: IBattlefieldDraft): boolean => {
  const { board, depth, fords } = draft;
  const side = new Map<number, number>();
  parts(board, (i) => depth[i] === DRY).forEach((part, at) =>
    part.forEach((i) => side.set(i, at)),
  );
  return parts(board, (i) => fords.has(i) && depth[i] === 0).some(
    (ford) =>
      new Set(
        ford.flatMap((i) =>
          board.near[i]!.flatMap((n) => (side.has(n) ? [side.get(n)!] : [])),
        ),
      ).size > 1,
  );
};

const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/** The dry hexes of a map. */
const landOf = (draft: IBattlefieldDraft): number[] =>
  indexes(draft).filter((i) => draft.depth[i] === DRY);

/** The dry hexes that have one of these features. */
const landWith = (
  draft: IBattlefieldDraft,
  ...types: TerrainType[]
): number[] => {
  const hexes = hexesOf(draft);
  return landOf(draft).filter((i) =>
    hexes[i]!.features.some(({ type }) => types.includes(type)),
  );
};

/**
 * Mean height of the dry ground above the nearest hex of the main river,
 * within 2 hexes of it and from 4 hexes away.
 */
const rise = (draft: IBattlefieldDraft) => {
  const line = draft.rivers[0]!;
  const { gap, owner } = spreadFrom(draft.board, line);
  const above = (hexes: readonly number[]) =>
    mean(hexes.map((i) => draft.level[i]! - draft.level[line[owner[i]!]!]!));
  const land = landOf(draft);
  return {
    near: above(land.filter((i) => gap[i]! <= 2)),
    far: above(land.filter((i) => gap[i]! >= 4)),
  };
};

describe.each(RADII)('a river valley of radius %i', (radius) => {
  it('has no water that runs uphill or stands above its bank', () => {
    expect(mapsOf(radius).map(waterFaults)).toEqual(SEEDS.map(() => []));
  });

  it('keeps every hex within its step limit, banks aside', () => {
    expect(mapsOf(radius).map(tooSteep)).toEqual(SEEDS.map(() => []));
  });

  it('has a river from edge to edge', () => {
    for (const draft of mapsOf(radius)) {
      const line = draft.rivers[0]!;
      expect(draft.board.onEdge[line[0]!]).toBe(true);
      expect(draft.board.onEdge[line.at(-1)!]).toBe(true);
      expect(line.filter((i) => draft.depth[i] === DRY)).toEqual([]);
    }
  });

  it('has a river that ends lower than it starts', () => {
    for (const draft of mapsOf(radius)) {
      const line = draft.rivers[0]!;
      expect(
        draft.level[line[0]!]! - draft.level[line.at(-1)!]!,
      ).toBeGreaterThan(0);
    }
  });

  it('has a flat floor along the river and slopes farther out', () => {
    const rises = mapsOf(radius).map(rise);
    const near = mean(rises.map((r) => r.near));
    expect(near).toBeLessThanOrEqual(1.2);
    expect(mean(rises.map((r) => r.far)) - near).toBeGreaterThanOrEqual(1.3);
  });

  it('lays mud, mostly near the water, and rough', () => {
    const rough: number[] = [];
    const mudGap: number[] = [];
    const landGap: number[] = [];
    for (const draft of mapsOf(radius)) {
      const land = landOf(draft);
      const mud = landWith(draft, TerrainType.Mud);
      expect(mud.length / land.length).toBeGreaterThanOrEqual(0.04);
      expect(mud.length / land.length).toBeLessThanOrEqual(0.06);
      rough.push(landWith(draft, TerrainType.Rough).length / land.length);
      const { gap } = spreadFrom(draft.board, wetHexes(draft));
      mudGap.push(mean(mud.map((i) => gap[i]!)));
      landGap.push(mean(land.map((i) => gap[i]!)));
    }
    expect(mean(rough)).toBeGreaterThanOrEqual(0.03);
    expect(mean(rough)).toBeLessThanOrEqual(0.06);
    expect(mean(mudGap)).toBeLessThan(mean(landGap));
  });

  it('makes about a third of the woods heavy', () => {
    const heavy = mapsOf(radius).map(
      (draft) =>
        landWith(draft, TerrainType.HeavyWoods).length /
        landWith(draft, TerrainType.LightWoods, TerrainType.HeavyWoods).length,
    );
    expect(mean(heavy)).toBeGreaterThanOrEqual(0.3);
    expect(mean(heavy)).toBeLessThanOrEqual(0.4);
  });

  if (radius >= 8)
    it('has a ford with dry ground on both sides', () => {
      expect(mapsOf(radius).map(hasCrossing)).toEqual(SEEDS.map(() => true));
    });

  it('leaves no start hex with ground that holds a unit fast', () => {
    const held: string[] = [];
    mapsOf(radius).forEach((draft, at) =>
      hexesOf(draft).forEach((hex, i) => {
        if (!isStart(draft.board, i)) return;
        for (const { type } of hex.features)
          if (
            type === TerrainType.HeavyWoods ||
            type === TerrainType.Rough ||
            type === TerrainType.Rubble
          )
            held.push(`seed ${SEEDS[at]} hex ${i}: ${type}`);
      }),
    );
    expect(held).toEqual([]);
  });

  it('gives trees to the asked share of the dry land', () => {
    for (const draft of mapsOf(radius)) {
      const land = indexes(draft).filter((i) => draft.depth[i] === DRY);
      const hexes = hexesOf(draft);
      const wooded = land.filter((i) =>
        hexes[i]!.features.some(
          ({ type }) =>
            type === TerrainType.LightWoods || type === TerrainType.HeavyWoods,
        ),
      );
      expect(
        Math.abs(wooded.length / land.length - SITE.vegetation),
      ).toBeLessThanOrEqual(0.06);
    }
  });

  it('is the same map from the same seed, whatever was made in between', () => {
    const first = hexesOf(make(7, radius));
    make(8, radius === 5 ? 8 : 5);
    expect(hexesOf(make(7, radius))).toEqual(first);
  });
});

it('clears the start rows of swamp', () => {
  const marsh: ISiteProfile = {
    ...SITE,
    groundCover: [{ terrain: TerrainType.Swamp, share: 0.3 }],
  };
  let elsewhere = 0;
  for (const seed of SEEDS) {
    const draft = makeGround(marsh, hexagonOf(8), new SeededRandom(seed));
    const swamp = landWith(draft, TerrainType.Swamp);
    expect(swamp.filter((i) => isStart(draft.board, i))).toEqual([]);
    elsewhere += swamp.length;
  }
  expect(elsewhere).toBeGreaterThan(0);
});

describe('settle', () => {
  it('does not lower a bank below its water on the way to the hexes behind', () => {
    const draft = newDraft(SITE, hexagonOf(5), new SeededRandom(1));
    const { board, height, limit, depth, level } = draft;
    // Water at level 3, a bank beside it, a low hex and a high hex beside the
    // bank. Only the bank and the high hex are held to a step of one level.
    const water = board.at(0, 0);
    const bank = board.at(1, 0);
    const low = board.at(0, 1);
    const behind = board.at(2, 0);
    height.fill(5);
    limit.fill(99);
    height[water] = 3;
    depth[water] = 1;
    height[low] = 0;
    limit[bank] = 1;
    limit[behind] = 1;
    settle(draft);
    expect([bank, behind].map((i) => [coordOf(board, i), level[i]])).toEqual([
      [{ q: 1, r: 0 }, 3],
      [{ q: 2, r: 0 }, 4],
    ]);
  });
});

describe('makeGround', () => {
  it('throws for a landform it has no shape for', () => {
    expect(() =>
      makeGround(
        { ...SITE, landform: 'nowhere' as Landform },
        hexagonOf(5),
        new SeededRandom(1),
      ),
    ).toThrow(RangeError);
  });

  // Until step 28 is merged nobody has stored a generated map, so a step that
  // changes maps on purpose updates these hashes and says why in its pull
  // request. From step 28 on it also raises GENERATOR_VERSION.
  it.each([
    [5, [1928787422, 194483453, 1594236921]],
    [8, [2995386756, 1526637503, 3648130021]],
    [12, [525769026, 3758548837, 2935565368]],
    [17, [1656563843, 1152756320, 477315891]],
  ])('makes the pinned hexes at radius %i', (radius, hashes) => {
    expect(
      [1, 2, 3].map((seed) =>
        identitySeed(JSON.stringify(hexesOf(make(seed, radius)))),
      ),
    ).toEqual(hashes);
  });
});
