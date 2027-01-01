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
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { startRowOf } from '@/utils/gameplay/deployRows';
import { identitySeed } from '@/utils/gameplay/identitySeed';
import { calculateLOS } from '@/utils/gameplay/lineOfSight';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

import { boardOf, coordOf, hexGap, nearestTo, straightest } from '../board';
import { crossingGround } from '../crossing';
import {
  type IBattlefieldDraft,
  DRY,
  hexesOf,
  isStart,
  newDraft,
  parts,
  wetHexes,
} from '../draft';
import { generateBattlefield } from '../generate';
import { makeGround } from '../ground';
import { guaranteeFaults } from '../guarantees';
import { hills } from '../shapes/hills';
import { TRIAL_SITES } from '../trialSites';
import { waterFaults } from '../water';

const LANDFORMS = ['plain', 'hills'] as const;
const WATERS: readonly SiteWater[] = ['none', 'river', 'lake'];
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

/** The offered site of a landform with a water. */
const siteOf = (landform: Landform, water: SiteWater): ISiteProfile =>
  TRIAL_SITES[landform]![water]!;

/** The dry plain where nothing grows, as on a world without air. */
const BARE: ISiteProfile = {
  ...TRIAL_SITES.plain!.none!,
  plants: 'none',
  vegetation: 0,
};

const make = (
  site: ISiteProfile,
  seed: number,
  radius: number,
): IBattlefieldDraft =>
  makeGround(site, hexagonOf(radius), new SeededRandom(seed));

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
  // and 3 have two steps at radius 17. The prototype's noise does the same. A
  // rise across the way past a lake adds up to a step or two more.
  it.each(['river', 'lake'] as const)(
    'has a plain of nearly one level, water %s',
    (water) => {
      const maps = mapsOf('plain', water, radius);
      const spans = maps.filter((d) => !d.limit.includes(2)).map(span);
      expect(Math.max(...spans)).toBeLessThanOrEqual(2);
      expect(spans.filter((levels) => levels !== 1).length).toBeLessThanOrEqual(
        2,
      );
      expect(Math.max(...maps.map(span))).toBeLessThanOrEqual(3);
    },
  );

  // A dry plain has a rise or a dry bed on some maps. The rise stands 2 above
  // the ground beside it, so such a plain has up to 3 levels, not 2 as before:
  // of 400 seeds, 92 to 117 have 3 and none 4.
  it('has a dry plain of one to three levels', () => {
    const spans = mapsOf('plain', 'none', radius).map(span);
    expect(Math.min(...spans)).toBeGreaterThanOrEqual(1);
    expect(Math.max(...spans)).toBeLessThanOrEqual(3);
  });

  // Where nothing grows, the rise is the only thing that may stand on a plain.
  it('has a bare plain of three levels at most', () => {
    const spans = SEEDS.map((seed) => span(make(BARE, seed, radius)));
    expect(Math.max(...spans)).toBeLessThanOrEqual(3);
  });

  // On the smallest board a lake can take the low ground: 4 of 400 seeds.
  it.each(WATERS)('has hills two steps high or more, water %s', (water) => {
    const low = mapsOf('hills', water, radius)
      .map(span)
      .filter((levels) => levels < 2);
    expect(low.length).toBeLessThanOrEqual(
      radius === 5 && water === 'lake' ? 1 : 0,
    );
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
      // One level for the water and for the islands in it.
      expect(
        new Set([...wet, ...draft.islands].map((i) => draft.level[i])).size,
      ).toBe(1);
      const shore = Array.from(wet).filter((i) =>
        draft.board.near[i]!.some((n) => !wet.has(n)),
      );
      expect(
        shore.filter((i) => draft.depth[i] !== 1 && !draft.fords.has(i)),
      ).toEqual([]);
      expect(waterFaults(draft)).toEqual([]);
    }
  });

  it.each(LANDFORMS)('keeps a lake of a %s where it may be', (landform) => {
    for (const draft of mapsOf(landform, 'lake', radius)) {
      const { board, depth } = draft;
      const wet = wetHexes(draft);
      for (const side of [1, -1]) {
        const row = Array.from({ length: board.count }, (_, i) => i).filter(
          (i) => isStart(board, i, side),
        );
        expect(row.filter((i) => depth[i] !== DRY).length).toBeLessThanOrEqual(
          Math.floor(row.length / 3),
        );
      }
      const middle = nearestTo(board, 0, 0);
      expect(wet.filter((i) => hexGap(board, i, middle) < 2)).toEqual([]);
      if (wet.length < 40)
        expect(Math.max(...wet.map((i) => depth[i]!))).toBeLessThanOrEqual(2);
      // An island has trees or rough on it, but for the start rows.
      const hexes = hexesOf(draft);
      for (const i of draft.islands)
        if (!isStart(board, i))
          expect(hexes[i]!.features[0]!.type).not.toBe(TerrainType.Clear);
    }
  });

  it.each(LANDFORMS)('winds the river of a %s', (landform) => {
    const long = mapsOf(landform, 'river', radius).map((draft) =>
      straightest(draft.board, draft.rivers[0]!),
    );
    expect(Math.max(...long)).toBeLessThanOrEqual(radius);
  });

  // The grove of a dry plain, on the finished map: lanes clear some of it.
  it('has woods in the middle third of every dry plain', () => {
    const board = boardOf(hexagonOf(radius));
    const fewest = SEEDS.map((seed) => {
      const site = siteOf('plain', 'none');
      const result = generateBattlefield({ site, seed, radius });
      if (!result.ok) return 0;
      return result.battlefield.hexes.filter(
        ({ coordinate, features }) =>
          Math.abs(coordinate.r) <= Math.floor(board.radius / 3) &&
          features.some(
            ({ type }) =>
              type === TerrainType.LightWoods ||
              type === TerrainType.HeavyWoods,
          ),
      ).length;
    });
    expect(Math.min(...fewest)).toBeGreaterThanOrEqual(
      { 5: 1, 8: 3, 12: 8, 17: 16 }[radius],
    );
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
          ? guaranteeFaults(result.battlefield.hexes, hexagonOf(radius))
          : result.faults;
        expect({ water, seed, faults }).toEqual({ water, seed, faults: [] });
      }
  });
});

/*
 * On the smallest board a river near a start row leaves too little room to
 * start, and these seeds then failed all their tries.
 */
it.each([
  ['hills', 146],
  ['hills', 246],
  ['hills', 1010],
  ['plain', 1715],
] as const)('makes a map of radius 5 for a %s river, seed %i', (on, seed) => {
  const site = siteOf(on, 'river');
  expect(generateBattlefield({ site, seed, radius: 5 }).ok).toBe(true);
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

/** Length over width of a body of hexes, from how they spread. */
const elongation = (
  draft: IBattlefieldDraft,
  hexes: readonly number[],
): number => {
  const { u, v } = draft.board;
  const mu = mean(hexes.map((i) => u[i]!));
  const mv = mean(hexes.map((i) => v[i]!));
  const a = mean(hexes.map((i) => (u[i]! - mu) * (u[i]! - mu)));
  const c = mean(hexes.map((i) => (v[i]! - mv) * (v[i]! - mv)));
  const b = mean(hexes.map((i) => (u[i]! - mu) * (v[i]! - mv)));
  const half = Math.sqrt(((a - c) / 2) * ((a - c) / 2) + b * b);
  return Math.sqrt(((a + c) / 2 + half) / ((a + c) / 2 - half));
};

/** How much longer the hops of every third hex are than the line end to end. */
const winding = (draft: IBattlefieldDraft): number => {
  const { u, v } = draft.board;
  const line = draft.rivers[0]!;
  const hop = (i: number, j: number) =>
    Math.sqrt((u[i]! - u[j]!) ** 2 + (v[i]! - v[j]!) ** 2);
  let sum = 0;
  let at = 0;
  for (; at + 3 < line.length; at += 3) sum += hop(line[at]!, line[at + 3]!);
  return (sum + hop(line[at]!, line.at(-1)!)) / hop(line[0]!, line.at(-1)!);
};

type Limits = readonly [number, number];
/**
 * Share of a plain above its lowest level. Means of 40 seeds, over 4000 of
 * them: 0.62 to 0.76 dry, 0.55 to 0.66 with water.
 */
const PLAIN_RAISED: Limits = [0.52, 0.8];
/** Share of hills two levels or more above their foot; 0.59 to 0.72 likewise. */
const HILLS_HIGH: Limits = [0.6, 0.73];
/** Share of all hexes under water. */
const WATER_SHARE: Record<
  (typeof LANDFORMS)[number],
  Record<'river' | 'lake', Limits>
> = {
  plain: { river: [0.125, 0.155], lake: [0.095, 0.14] },
  hills: { river: [0.125, 0.155], lake: [0.095, 0.14] },
};

/*
 * What makes each kind of map what it is, as the mean of 40 seeds at radius 12.
 * The limits come from 400 seeds (the means of ten runs of 40), widened a
 * little. A landform that loses its shape, or a water its size, leaves them.
 */
describe('on average, at radius 12', () => {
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

  // 40 seeds give 6.5 to 14 pairs of dry hexes two levels apart on a map.
  it.each(WATERS)('hills have steps of two levels, water %s', (kind) => {
    const steps = measured('hills', kind, ({ board, depth, level }) => {
      let pairs = 0;
      for (let i = 0; i < board.count; i++)
        for (const j of board.near[i]!)
          if (j > i && depth[i] === DRY && depth[j] === DRY)
            if (Math.abs(level[i]! - level[j]!) === 2) pairs++;
      return pairs;
    });
    expect(steps).toBeGreaterThanOrEqual(5);
  });

  it.each(LANDFORMS)('a river and a lake of a %s keep their size', (on) => {
    for (const kind of ['river', 'lake'] as const) {
      const share = measured(on, kind, water);
      expect(share).toBeGreaterThanOrEqual(WATER_SHARE[on][kind][0]);
      expect(share).toBeLessThanOrEqual(WATER_SHARE[on][kind][1]);
    }
  });
});

/** Share of the dry hexes `levels` or more above the lowest of its map. */
const above = (draft: IBattlefieldDraft, levels: number): number => {
  const land = landOf(draft);
  const lowest = Math.min(...land.map((i) => draft.level[i]!));
  return (
    land.filter((i) => draft.level[i]! - lowest >= levels).length / land.length
  );
};

/*
 * Lakes, rivers and dry plains differ from map to map: shares of 40 seeds at
 * radius 12, with limits a little outside ten such runs, 400 seeds.
 */
describe('over many maps, at radius 12', () => {
  const share = (
    maps: readonly IBattlefieldDraft[],
    is: (draft: IBattlefieldDraft) => boolean,
  ): number => maps.filter(is).length / maps.length;
  const within = (value: number, [low, high]: Limits) => {
    expect(value).toBeGreaterThanOrEqual(low);
    expect(value).toBeLessThanOrEqual(high);
  };

  describe.each(LANDFORMS)('the lakes of a %s', (landform) => {
    const lakes = () => mapsOf(landform, 'lake', 12);
    const size = (draft: IBattlefieldDraft) =>
      wetHexes(draft).length / draft.board.count;

    it('are ponds as well as large lakes', () => {
      within(
        share(lakes(), (d) => size(d) < 0.09),
        [0.15, 0.5],
      );
      within(
        share(lakes(), (d) => size(d) > 0.14),
        [0.15, 0.5],
      );
    });

    it('lie north and south of the middle, left and right of it', () => {
      const side = (axis: 'u' | 'v') =>
        share(
          lakes(),
          (d) => mean(wetHexes(d).map((i) => d.board[axis][i]!)) > 0,
        );
      within(side('u'), [0.25, 0.75]);
      within(side('v'), [0.25, 0.75]);
    });

    it('are long as well as round', () => {
      const long = lakes().map((d) => elongation(d, wetHexes(d)));
      within(mean(long), [1.9, 2.5]);
      expect(Math.min(...long)).toBeLessThan(1.3);
    });

    it('have an island now and then', () => {
      within(
        share(lakes(), (d) => d.islands.size > 0),
        [0.15, 0.45],
      );
    });

    it('are now and then two pools joined by a ford', () => {
      within(
        share(lakes(), (d) => d.fords.size > 0),
        [0.07, 0.35],
      );
    });

    it('are 3 deep in some, not in all', () => {
      within(
        share(lakes(), (d) => wetHexes(d).some((i) => d.depth[i] === 3)),
        [0.28, 0.68],
      );
    });

    // Without a shelf every hex of depth 1 would lie on a shore.
    it('often have a shallow shelf', () => {
      const shelf = (d: IBattlefieldDraft) =>
        wetHexes(d).filter(
          (i) =>
            d.depth[i] === 1 &&
            d.board.near[i]!.every((n) => d.depth[n] !== DRY),
        ).length >= 3;
      within(share(lakes(), shelf), [0.4, 0.85]);
    });
  });

  /** Most hexes of one row in a line that are shore to the same side. */
  const straightShore = ({ board, depth }: IBattlefieldDraft): number => {
    const dry = (q: number, r: number) => {
      const i = board.at(q, r);
      return i >= 0 && depth[i] === DRY;
    };
    let most = 0;
    for (const side of [-1, 1])
      for (let r = -board.radius; r <= board.radius; r++) {
        let run = 0;
        for (let q = -board.radius; q <= board.radius; q++) {
          const i = board.at(q, r);
          const shore =
            i >= 0 &&
            depth[i] !== DRY &&
            dry(side < 0 ? q + 1 : q - 1, r + side) &&
            dry(q, r + side);
          run = shore ? run + 1 : 0;
          most = Math.max(most, run);
        }
      }
    return most;
  };

  // A limit on where water may lie shows as a ruled shore on the largest board.
  it.each(LANDFORMS)('the lakes of a %s have no ruled shore', (landform) => {
    expect(
      mean(mapsOf(landform, 'lake', 17).map(straightShore)),
    ).toBeLessThanOrEqual(4.5);
  });

  /*
   * Mean height under the course less the mean height of the map, both of the
   * ground the shape made, before the river is cut into it. A course that does
   * not care gives 0, a weak price for height about -0.27, this one -0.57.
   */
  it('keeps the rivers of hills to low ground', () => {
    const under = [8, 12, 17].flatMap((radius) =>
      SEEDS.map((seed) => {
        const site = siteOf('hills', 'river');
        const ground = newDraft(
          site,
          hexagonOf(radius),
          new SeededRandom(seed),
        );
        hills(ground);
        const line = make(site, seed, radius).rivers[0]!;
        return (
          mean(line.map((i) => ground.height[i]!)) -
          mean(Array.from(ground.height))
        );
      }),
    );
    expect(mean(under)).toBeLessThanOrEqual(-0.45);
  });

  it.each(LANDFORMS)('the rivers of a %s wind', (landform) => {
    expect(
      mean(mapsOf(landform, 'river', 12).map(winding)),
    ).toBeGreaterThanOrEqual(1.2);
  });

  // A river runs from one start row to the other, or from flank to flank.
  it.each(LANDFORMS)('rivers of a %s run either way', (landform) => {
    const flankToFlank = ({ board, rivers }: IBattlefieldDraft) => {
      const from = rivers[0]![0]!;
      const to = rivers[0]!.at(-1)!;
      return (
        Math.abs(board.u[from]! - board.u[to]!) >
        Math.abs(board.v[from]! - board.v[to]!)
      );
    };
    within(share(mapsOf(landform, 'river', 12), flankToFlank), [0.15, 0.8]);
  });

  describe('dry plains', () => {
    const plains = () => mapsOf('plain', 'none', 12);
    // A bed lies only where the climate is dry.
    const desert = () =>
      SEEDS.map((seed) =>
        make({ ...siteOf('plain', 'none'), climate: 'desert' }, seed, 12),
      );
    const largest = (d: IBattlefieldDraft, are: (i: number) => boolean) =>
      Math.max(0, ...parts(d.board, are).map((part) => part.length));
    const hasBed = (d: IBattlefieldDraft) => d.bed.includes(1);

    it('have a dry bed on some', () => {
      within(share(desert(), hasBed), [0.15, 0.55]);
    });

    // Counted where no rise is: the site's scattered rough gathers at a rise.
    it('have a field of rough on some', () => {
      const field = (d: IBattlefieldDraft) =>
        largest(d, (i) => d.ground[i] === TerrainType.Rough) >= 15;
      const flat = plains().filter((d) => !d.limit.includes(2));
      within(share(flat, field), [0.3, 0.7]);
    });

    // A third of the width each: the middle third must not draw them in.
    it('have their grove left, in the middle and right', () => {
      const at = (d: IBattlefieldDraft) =>
        mean(Array.from(d.grove, (i) => d.board.u[i]!));
      within(
        share(plains(), (d) => at(d) < -4),
        [0.15, 0.55],
      );
      within(
        share(plains(), (d) => Math.abs(at(d)) <= 4),
        [0.15, 0.5],
      );
      within(
        share(plains(), (d) => at(d) > 4),
        [0.15, 0.55],
      );
    });

    it('lay a dry bed below the ground beside it', () => {
      for (const { board, bed, level } of desert().filter(hasBed)) {
        const fall: number[] = [];
        for (let i = 0; i < board.count; i++)
          if (bed[i])
            for (const j of board.near[i]!)
              if (!bed[j]) fall.push(level[j]! - level[i]!);
        expect(mean(fall)).toBeGreaterThanOrEqual(0.5);
      }
    });

    it('grow no trees on rough ground', () => {
      for (const { woods, ground } of plains())
        expect(
          woods.filter((w, i) => w > 0 && ground[i] === TerrainType.Rough),
        ).toHaveLength(0);
    });

    it('have a rise that cuts sight on some', () => {
      within(share(plains(), hasRise), [0.15, 0.55]);
    });
  });

  /** Hexes of a draft that stand 2 above a neighbour, off any dry bed. */
  const risen = ({ board, bed, level }: IBattlefieldDraft): number[] =>
    Array.from({ length: board.count }, (_, i) => i).filter(
      (i) =>
        !bed[i] &&
        board.near[i]!.some((n) => !bed[n] && level[i]! - level[n]! === 2),
    );
  const hasRise = (d: IBattlefieldDraft): boolean => risen(d).length >= 5;
  /** Rise hexes on a start row, behind one or just before: there are to be none. */
  const nearStart = ({ board, limit }: IBattlefieldDraft): number[] =>
    Array.from({ length: board.count }, (_, i) => i).filter(
      (i) =>
        limit[i] === 2 &&
        Math.abs(board.r[i]!) >=
          startRowOf('player', hexagonOf(board.radius)) - 1,
    );

  describe('bare plains', () => {
    const plains = () => SEEDS.map((seed) => make(BARE, seed, 12));

    it('are nearly flat', () => {
      const raised = mean(plains().map((d) => above(d, 1)));
      within(raised, PLAIN_RAISED);
    });

    it('have a rise with gaps in it on many', () => {
      const rises = plains().filter(hasRise);
      for (const d of rises) expect(nearStart(d)).toEqual([]);
      // One rise to a plain: it takes at most 4 hexes for each of the radius.
      const hexes = plains().map((d) => d.limit.filter((n) => n === 2).length);
      expect(Math.max(...hexes)).toBeLessThanOrEqual(12 * 4);
      within(rises.length / SEEDS.length, [0.4, 0.85]);
      const broken = (d: IBattlefieldDraft) => {
        const on = new Set(risen(d));
        return parts(d.board, (i) => on.has(i)).length >= 2;
      };
      expect(share(rises, broken)).toBeGreaterThanOrEqual(0.9);
    });

    // On the finished maps, between every start hex of one side and every one
    // of the other. Without a rise all of them see each other.
    it('block sight between some start hexes, and stay open on some', () => {
      const seen = SEEDS.map((seed) => {
        const result = generateBattlefield({ site: BARE, seed, radius: 12 });
        if (!result.ok) return 1;
        const { grid, board } = crossingGround(
          result.battlefield.hexes,
          hexagonOf(12),
        );
        const [north, south] = [-1, 1].map((side) =>
          Array.from({ length: board.count }, (_, i) => i).filter((i) =>
            isStart(board, i, side),
          ),
        );
        let clear = 0;
        for (const i of north!)
          for (const j of south!)
            if (calculateLOS(coordOf(board, i), coordOf(board, j), grid).hasLOS)
              clear++;
        return clear / (north!.length * south!.length);
      });
      expect(mean(seen)).toBeLessThanOrEqual(0.85);
      within(seen.filter((v) => v === 1).length / SEEDS.length, [0.15, 0.55]);
    });
  });

  /*
   * A lake to a flank leaves the straight way between the starts dry: the
   * middle third of the rows, a fifth of the radius to each side. Of 400 seeds
   * at radius 17, 41 % of the plains and 39 % of the hills.
   */
  describe('lakes to a flank, at radius 17', () => {
    const onTheWay = ({ board }: IBattlefieldDraft) =>
      Array.from({ length: board.count }, (_, i) => i).filter(
        (i) => Math.abs(board.r[i]!) <= 5 && Math.abs(board.u[i]!) <= 3,
      );
    const dryWay = (landform: Landform) =>
      mapsOf(landform, 'lake', 17).filter((d) =>
        onTheWay(d).every((i) => d.depth[i] === DRY),
      );
    const spur = (d: IBattlefieldDraft) =>
      onTheWay(d).some((i) => d.grove.has(i));

    it.each(LANDFORMS)('still occur on a %s', (landform) => {
      within(dryWay(landform).length / SEEDS.length, [0.2, 0.6]);
    });

    it.each(LANDFORMS)('often get a wooded spur on a %s', (landform) => {
      within(share(dryWay(landform), spur), [0.2, 0.7]);
      // Water on the way is enough: such a map gets none.
      const dry = new Set(dryWay(landform));
      expect(
        mapsOf(landform, 'lake', 17).filter((d) => !dry.has(d) && spur(d)),
      ).toEqual([]);
    });

    it('keep the rise past a lake off the start rows', () => {
      for (const radius of SUPPORTED_MAP_RADII)
        for (const d of mapsOf('plain', 'lake', radius))
          expect(nearStart(d)).toEqual([]);
    });

    // The plain has no steep patches, so a step limit of 2 marks the rise.
    it('often get a rise on a plain, and sometimes nothing', () => {
      const rise = (d: IBattlefieldDraft) =>
        onTheWay(d).some((i) => d.limit[i] === 2);
      within(share(dryWay('plain'), rise), [0.15, 0.6]);
      within(
        share(dryWay('plain'), (d) => !rise(d) && !spur(d)),
        [0.03, 0.35],
      );
    });
  });
});

// Until step 28 is merged nobody has stored a generated map, so a step that
// changes maps on purpose updates these hashes and says why in its pull
// request. From step 28 on it also raises GENERATOR_VERSION.
it.each([
  ['plain', 'none', 8, [3778059055, 916299469]],
  ['plain', 'none', 12, [918233860, 1301724642]],
  ['plain', 'river', 8, [3941841445, 2913623244]],
  ['plain', 'river', 12, [949246245, 217575596]],
  ['plain', 'lake', 8, [1611187017, 1636651157]],
  ['plain', 'lake', 12, [2997144723, 4071431084]],
  ['hills', 'none', 8, [1924803955, 2285677667]],
  ['hills', 'none', 12, [4210213524, 641381140]],
  ['hills', 'river', 8, [1124937483, 2351237999]],
  ['hills', 'river', 12, [471774182, 390335684]],
  ['hills', 'lake', 8, [1023609868, 4269355054]],
  ['hills', 'lake', 12, [3245611060, 2509640270]],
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
