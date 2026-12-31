/**
 * The plain and the hills, the river that finds its own way over them, and
 * lakes.
 */
import type { BattlefieldRadius } from '@/types/battlefield/Battlefield';
import type {
  ISiteProfile,
  Landform,
  SiteWater,
} from '@/types/battlefield/SiteProfile';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { identitySeed } from '@/utils/gameplay/identitySeed';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

import {
  type IBattlefieldDraft,
  DRY,
  hexesOf,
  parts,
  wetHexes,
} from '../draft';
import { generateBattlefield } from '../generate';
import { makeGround } from '../ground';
import { guaranteeFaults } from '../guarantees';
import { TRIAL_SITES } from '../trialSites';
import { waterFaults } from '../water';

const LANDFORMS = ['plain', 'hills'] as const;
const WATERS: readonly SiteWater[] = ['none', 'river', 'lake'];
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

/** The offered site of a landform with a water. */
const siteOf = (landform: Landform, water: SiteWater): ISiteProfile =>
  TRIAL_SITES[landform]![water]!;

const make = (
  site: ISiteProfile,
  seed: number,
  radius: number,
): IBattlefieldDraft => makeGround(site, radius, new SeededRandom(seed));

const made = new Map<string, IBattlefieldDraft[]>();

/** The ground of seeds 1 to 40, made once for the tests that only read. */
const mapsOf = (
  landform: Landform,
  water: SiteWater,
  radius: number,
): IBattlefieldDraft[] => {
  const key = `${landform} ${water} ${radius}`;
  const known =
    made.get(key) ??
    SEEDS.map((seed) => make(siteOf(landform, water), seed, radius));
  made.set(key, known);
  return known;
};

const landOf = (draft: IBattlefieldDraft): number[] =>
  Array.from({ length: draft.board.count }, (_, i) => i).filter(
    (i) => draft.depth[i] === DRY,
  );

/** Levels between the highest and the lowest dry hex. */
const span = (draft: IBattlefieldDraft): number => {
  const levels = landOf(draft).map((i) => draft.level[i]!);
  return Math.max(...levels) - Math.min(...levels);
};

const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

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

describe.each(SUPPORTED_MAP_RADII)('radius %i', (radius) => {
  // Not every plain has exactly one step: of 400 seeds, 19 are flat at radius 5
  // and 3 have two steps at radius 17. The prototype's noise does the same.
  it.each(WATERS)('has a plain of nearly one level, water %s', (water) => {
    const spans = mapsOf('plain', water, radius).map(span);
    expect(Math.max(...spans)).toBeLessThanOrEqual(2);
    expect(spans.filter((levels) => levels !== 1).length).toBeLessThanOrEqual(
      2,
    );
  });

  it.each(WATERS)('has hills two steps high or more, water %s', (water) => {
    expect(
      Math.min(...mapsOf('hills', water, radius).map(span)),
    ).toBeGreaterThanOrEqual(2);
  });

  it.each(LANDFORMS)('has a river from edge to edge on a %s', (landform) => {
    for (const draft of mapsOf(landform, 'river', radius)) {
      const line = draft.rivers[0]!;
      expect(draft.board.onEdge[line[0]!]).toBe(true);
      expect(draft.board.onEdge[line.at(-1)!]).toBe(true);
      expect(line.filter((i) => draft.depth[i] === DRY)).toEqual([]);
      expect(waterFaults(draft)).toEqual([]);
    }
  });

  if (radius >= 8)
    it.each(LANDFORMS)('has a ford across the river of a %s', (landform) => {
      expect(mapsOf(landform, 'river', radius).map(hasCrossing)).toEqual(
        SEEDS.map(() => true),
      );
    });

  it.each(LANDFORMS)('has one level lake on a %s', (landform) => {
    for (const draft of mapsOf(landform, 'lake', radius)) {
      const wet = new Set(wetHexes(draft));
      expect(parts(draft.board, (i) => wet.has(i))).toHaveLength(1);
      expect(wet.size).toBeGreaterThanOrEqual(5);
      expect(new Set(Array.from(wet, (i) => draft.level[i])).size).toBe(1);
      const shore = Array.from(wet).filter((i) =>
        draft.board.near[i]!.some((n) => !wet.has(n)),
      );
      expect(shore.map((i) => draft.depth[i])).toEqual(shore.map(() => 1));
      expect(waterFaults(draft)).toEqual([]);
    }
  });

  it.each(LANDFORMS)('gives trees their share of a %s', (landform) => {
    for (const water of WATERS)
      for (const draft of mapsOf(landform, water, radius)) {
        const hexes = hexesOf(draft);
        const land = landOf(draft);
        const wooded = land.filter((i) =>
          hexes[i]!.features.some(
            ({ type }) =>
              type === TerrainType.LightWoods ||
              type === TerrainType.HeavyWoods,
          ),
        );
        expect(
          Math.abs(
            wooded.length / land.length - siteOf(landform, water).vegetation,
          ),
        ).toBeLessThanOrEqual(0.06);
      }
  });

  it.each(LANDFORMS)('makes maps of every %s without a fault', (landform) => {
    for (const water of WATERS)
      for (const seed of SEEDS) {
        const site = siteOf(landform, water);
        const result = generateBattlefield({ site, seed, radius });
        const faults = result.ok
          ? guaranteeFaults(result.battlefield.hexes, radius)
          : result.faults;
        expect({ water, seed, faults }).toEqual({ water, seed, faults: [] });
      }
  });
});

describe('the sites', () => {
  it.each(LANDFORMS)(
    'offer a %s dry first, then river and lake',
    (landform) => {
      expect(Object.keys(TRIAL_SITES[landform]!)).toEqual(WATERS);
    },
  );

  it('put swamp beside the lake of the hills only', () => {
    const swamp = (water: SiteWater) =>
      siteOf('hills', water).groundCover.some(
        ({ terrain }) => terrain === TerrainType.Swamp,
      );
    expect(WATERS.map(swamp)).toEqual([false, false, true]);
  });
});

type Limits = readonly [number, number];
/** Share of a plain above its lowest level; 400 seeds give 0.58 to 0.66. */
const PLAIN_RAISED: Limits = [0.55, 0.69];
/** Share of hills two levels or more above their foot; measured 0.63 to 0.70. */
const HILLS_HIGH: Limits = [0.6, 0.73];
/** Share of all hexes under water. */
const WATER_SHARE: Record<
  (typeof LANDFORMS)[number],
  Record<'river' | 'lake', Limits>
> = {
  plain: { river: [0.1, 0.125], lake: [0.132, 0.165] },
  hills: { river: [0.107, 0.13], lake: [0.132, 0.165] },
};

/*
 * What makes each kind of map what it is, as the mean of 40 seeds at radius 12.
 * The limits come from 400 seeds (the means of ten runs of 40), widened a
 * little. A landform that loses its shape, or a water its size, leaves them.
 */
describe('on average, at radius 12', () => {
  /** Share of the dry hexes `levels` or more above the lowest of its map. */
  const above = (draft: IBattlefieldDraft, levels: number): number => {
    const land = landOf(draft);
    const lowest = Math.min(...land.map((i) => draft.level[i]!));
    return (
      land.filter((i) => draft.level[i]! - lowest >= levels).length /
      land.length
    );
  };
  const water = (draft: IBattlefieldDraft): number =>
    wetHexes(draft).length / draft.board.count;
  const measured = (
    landform: Landform,
    kind: SiteWater,
    value: (draft: IBattlefieldDraft) => number,
  ): number => mean(mapsOf(landform, kind, 12).map(value));

  it.each(WATERS)('a plain is nearly flat, water %s', (kind) => {
    const raised = measured('plain', kind, (draft) => above(draft, 1));
    expect(raised).toBeGreaterThanOrEqual(PLAIN_RAISED[0]);
    expect(raised).toBeLessThanOrEqual(PLAIN_RAISED[1]);
  });

  it.each(WATERS)('hills stand high above their foot, water %s', (kind) => {
    const high = measured('hills', kind, (draft) => above(draft, 2));
    expect(high).toBeGreaterThanOrEqual(HILLS_HIGH[0]);
    expect(high).toBeLessThanOrEqual(HILLS_HIGH[1]);
  });

  it.each(LANDFORMS)('a river and a lake of a %s keep their size', (on) => {
    for (const kind of ['river', 'lake'] as const) {
      const share = measured(on, kind, water);
      expect(share).toBeGreaterThanOrEqual(WATER_SHARE[on][kind][0]);
      expect(share).toBeLessThanOrEqual(WATER_SHARE[on][kind][1]);
    }
  });
});

// Until step 28 is merged nobody has stored a generated map, so a step that
// changes maps on purpose updates these hashes and says why in its pull
// request. From step 28 on it also raises GENERATOR_VERSION.
it.each([
  ['plain', 'none', 8, [2640620858, 189000925]],
  ['plain', 'none', 12, [2371747448, 1176280302]],
  ['plain', 'river', 8, [1261236243, 3670400952]],
  ['plain', 'river', 12, [4244135928, 1079607100]],
  ['plain', 'lake', 8, [3365526291, 1079058690]],
  ['plain', 'lake', 12, [3394860146, 1836954350]],
  ['hills', 'none', 8, [1924803955, 2285677667]],
  ['hills', 'none', 12, [4210213524, 641381140]],
  ['hills', 'river', 8, [296834339, 2218515742]],
  ['hills', 'river', 12, [3872642831, 3336259624]],
  ['hills', 'lake', 8, [3445111199, 2460745061]],
  ['hills', 'lake', 12, [266790950, 2076171754]],
] as const)(
  'makes the pinned maps: %s, %s, radius %i',
  (landform, water, radius, hashes) => {
    expect(
      [1, 2].map((seed) => {
        const result = generateBattlefield({
          site: siteOf(landform, water),
          seed,
          radius: radius as BattlefieldRadius,
        });
        return identitySeed(
          JSON.stringify(result.ok ? result.battlefield.hexes : result.faults),
        );
      }),
    ).toEqual(hashes);
  },
);
