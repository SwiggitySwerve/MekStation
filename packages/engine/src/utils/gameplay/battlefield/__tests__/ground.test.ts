import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { identitySeed } from '@/utils/gameplay/identitySeed';

import { type IBattlefieldDraft, DRY, hexesOf, isStart, parts } from '../draft';
import { makeGround } from '../ground';
import { TRIAL_SITES } from '../trialSites';
import { waterFaults } from '../water';

const SITE: ISiteProfile = TRIAL_SITES.valley!.river!;
const RADII = [5, 8, 12, 17];
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

const make = (seed: number, radius: number): IBattlefieldDraft =>
  makeGround(SITE, radius, new SeededRandom(seed));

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

describe('makeGround', () => {
  it('throws for a landform it has no shape for', () => {
    expect(() =>
      makeGround({ ...SITE, landform: 'plain' }, 5, new SeededRandom(1)),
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
