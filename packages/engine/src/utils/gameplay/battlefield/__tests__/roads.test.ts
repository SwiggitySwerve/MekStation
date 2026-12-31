import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { AXIAL_DIRECTION_DELTAS } from '@/types/gameplay/HexGridInterfaces';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { getMovementStepCostBreakdown } from '@/utils/gameplay/movement/calculations';
import { createGridFromHexTerrain } from '@/utils/gameplay/sessionTerrain';

import { coordOf, hexGap, nearestTo } from '../board';
import {
  type IBattlefieldDraft,
  DRY,
  hexesOf,
  newDraft,
  range,
} from '../draft';
import { makeGround } from '../ground';
import {
  grade,
  layRoad,
  layTrunks,
  paveGround,
  roadsReach,
  route,
} from '../settlement/roads';
import {
  type ISettlementWork,
  Use,
  around,
  free,
  lot,
} from '../settlement/site';
import { TRIAL_SITES } from '../trialSites';

const SITE: ISiteProfile = TRIAL_SITES.valley!.river!;

/** A place on a draft, with nothing laid yet. */
const placeOn = (
  draft: IBattlefieldDraft,
  centre = draft.board.at(0, 0),
): ISettlementWork => ({
  draft,
  random: new SeededRandom(1),
  use: new Uint8Array(draft.board.count),
  links: [],
  centre,
  reach: 3,
});

/** A place in the middle of flat clear ground of radius 5. */
const open = () => placeOn(newDraft(SITE, 5, new SeededRandom(1)));

const at = (work: ISettlementWork, q: number, r: number) =>
  work.draft.board.at(q, r);

/** Sets something on every hex of the row at `r`. */
const onRow = (work: ISettlementWork, r: number, set: (i: number) => void) =>
  range(work.draft.board.count)
    .filter((i) => work.draft.board.r[i] === r)
    .forEach(set);

/** The road from `from` to the one hex `to`. */
const wayTo = (work: ISettlementWork, to: number, from = work.centre) =>
  route(work, from, (i) => (i === to ? 0 : Infinity));

const featuresAt = (work: ISettlementWork, i: number) =>
  hexesOf(work.draft)[i]!.features;

const DIRT = { type: TerrainType.Road, level: 3 };
const PAVED = { type: TerrainType.Road, level: 1 };
const GRAVEL = { type: TerrainType.Road, level: 4 };
const bridge = (constructionFactor: number) => ({
  type: TerrainType.Bridge,
  level: 1,
  constructionFactor,
});
const water = (level: number) => ({ type: TerrainType.Water, level });

describe('route', () => {
  it.each([
    [0, -1],
    [1, -1],
    [1, 0],
    [0, 1],
    [-1, 1],
    [-1, 0],
  ])('runs straight from the centre to the edge towards %i,%i', (dq, dr) => {
    const work = open();
    expect(wayTo(work, at(work, 5 * dq, 5 * dr))).toEqual(
      [0, 1, 2, 3, 4, 5].map((k) => at(work, k * dq, k * dr)),
    );
  });

  // Each case offers a bent way and a straight one that costs 6 more.
  it.each(AXIAL_DIRECTION_DELTAS.map((_, d) => d))(
    'prices a turn of one hexside the same from direction %i',
    (d) => {
      const work = open();
      const [a, b] = [d, (d + 1) % 6].map((k) => AXIAL_DIRECTION_DELTAS[k]!);
      const bent = at(work, 2 * (a!.q + b!.q), 2 * (a!.r + b!.r));
      const straight = at(work, 4 * a!.q, 4 * a!.r);
      const way = route(work, work.centre, (i) =>
        i === bent ? 0 : i === straight ? 10 : Infinity,
      );
      expect(way.at(-1)).toBe(bent);
    },
  );

  it('takes a longer way along an old road', () => {
    const work = open();
    const old = [
      [0, 0],
      [1, -1],
      [2, -2],
      [2, -3],
      [2, -4],
      [2, -5],
      [1, -5],
      [0, -5],
    ].map(([q, r]) => at(work, q!, r!));
    layRoad(work, old, 3);
    expect(wayTo(work, old.at(-1)!)).toEqual(old);
  });

  it('counts it against a way that it runs beside another road', () => {
    const work = open();
    work.use[at(work, 1, -2)] = Use.Road;
    const north = at(work, 0, -4);
    const south = at(work, 0, 4);
    // Both are four steps away; the southern end costs 10 more.
    const way = route(work, work.centre, (i) =>
      i === north ? 0 : i === south ? 10 : Infinity,
    );
    expect(way.at(-1)).toBe(south);
  });

  it('takes the gap in a ridge', () => {
    const work = open();
    onRow(work, -2, (i) => (work.draft.level[i] = 3));
    const gap = at(work, 4, -2);
    work.draft.level[gap] = 0;
    const way = wayTo(work, at(work, 0, -5));
    expect(way).toContain(gap);
    expect(way.map((i) => work.draft.level[i]!)).toEqual(way.map(() => 0));
  });

  it('never enters the crest of a ridge, however long the way round', () => {
    const work = open();
    const from = at(work, -5, 0);
    const to = at(work, -3, -2);
    expect(wayTo(work, to, from)).toHaveLength(3);
    const crest = new Set<number>();
    // A wall along row -1, open at its east end, and one down the middle,
    // open at the south edge.
    const { q, r, count } = work.draft.board;
    range(count)
      .filter(
        (i) =>
          (r[i] === -1 && q[i] !== 5) ||
          (q[i] === 0 && r[i]! >= 0 && r[i]! < 5),
      )
      .forEach((i) => crest.add(i));
    work.draft.ridge = { crest, passes: new Set(), foot: [] };
    const way = wayTo(work, to, from);
    expect(way.filter((i) => crest.has(i))).toEqual([]);
    expect(way.length - 1).toBeGreaterThanOrEqual(
      10 * hexGap(work.draft.board, from, to),
    );
  });

  it('joins a road that leads there instead of running beside it', () => {
    const work = open();
    const end = at(work, 0, -5);
    const first = wayTo(work, end);
    layRoad(work, first, 3);
    const second = wayTo(work, end, at(work, 2, 0));
    const own = second.filter((i) => !first.includes(i));
    // One hex to reach the first road, then along it.
    expect(own.length).toBeLessThanOrEqual(2);
    expect(second.slice(own.length)).toEqual(
      first.slice(first.length - (second.length - own.length)),
    );
  });
});

describe('a road over water', () => {
  /** A river along row -2 and the road laid across it, one of the given level. */
  const across = (depth: number, level: 1 | 3) => {
    const work = open();
    onRow(work, -2, (i) => (work.draft.depth[i] = depth));
    const way = wayTo(work, at(work, 0, -5));
    layRoad(work, way, level);
    const wet = way.filter((i) => work.draft.depth[i] !== DRY);
    expect(wet).toHaveLength(1);
    return { work, i: wet[0]! };
  };

  it('fords a shallow river on a track, with gravel', () => {
    const { work, i } = across(1, 3);
    expect(featuresAt(work, i)).toEqual([water(0), GRAVEL]);
    expect([...work.draft.fords]).toEqual([i]);
  });

  it('bridges a shallow river when paved, and leaves the water under it', () => {
    const { work, i } = across(1, 1);
    expect(featuresAt(work, i)).toEqual([water(1), bridge(100)]);
    expect([...work.draft.fords]).toEqual([]);
  });

  it('bridges deep water on a track', () => {
    const { work, i } = across(2, 3);
    expect(featuresAt(work, i)).toEqual([water(2), bridge(40)]);
    expect([...work.draft.fords]).toEqual([]);
  });

  it('does not ford beside deep water, which would leave a step of 2', () => {
    const work = open();
    const i = at(work, 0, 0);
    work.draft.depth[i] = 1;
    work.draft.depth[at(work, 1, 0)] = 2;
    layRoad(work, [i], 3);
    expect(featuresAt(work, i)).toEqual([water(1), bridge(40)]);
  });

  // A truck breaks the ice over anything deeper than a ford.
  it.each([
    [0, 3, []],
    [1, 3, [bridge(40)]],
    [2, 3, [bridge(40)]],
    [1, 1, [bridge(100)]],
  ] as const)(
    'on ice over depth %i with a road of level %i builds %j',
    (depth, level, built) => {
      const ice = { type: TerrainType.Ice, level: 1 };
      const work = open();
      const i = at(work, 0, 0);
      work.draft.depth[i] = depth;
      work.draft.ice[i] = 1;
      layRoad(work, [i], level);
      expect(featuresAt(work, i)).toEqual([water(depth), ice, ...built]);
      expect(work.use[i]).toBe(Use.Bridge);
    },
  );

  /** Ice along row -1 that ends `end` hexes east of the way north. */
  const besideIce = (end: number, track: boolean) => {
    const work = open();
    onRow(work, -1, (i) => {
      if (work.draft.board.q[i]! >= end) return;
      work.draft.depth[i] = 1;
      work.draft.ice[i] = 1;
    });
    const to = at(work, 0, -4);
    const way = route(work, at(work, 0, 2), (i) => (i === to ? 0 : Infinity), {
      track,
    });
    return way.filter((i) => work.draft.ice[i]).length;
  };

  it('leads a track round ice where that is not far, and a paved road over it', () => {
    expect(besideIce(3, true)).toBe(0);
    expect(besideIce(9, true)).toBe(1);
    expect(besideIce(3, false)).toBe(1);
  });

  it('lets wheels across deep water', () => {
    const work = open();
    onRow(work, -2, (i) => (work.draft.depth[i] = 2));
    const way = wayTo(work, at(work, 0, -5));
    const k = way.findIndex((i) => work.draft.depth[i] !== DRY);
    const step = () =>
      getMovementStepCostBreakdown(
        createGridFromHexTerrain(5, hexesOf(work.draft)),
        coordOf(work.draft.board, way[k]!),
        'wheeled',
        coordOf(work.draft.board, way[k - 1]!),
      ).blockedReason;
    expect(step()).toBeDefined();
    layRoad(work, way, 3);
    expect(step()).toBeUndefined();
  });
});

describe('a road on dry ground', () => {
  it('takes the place of woods and ground, and paving wins over a track', () => {
    const work = open();
    const way = [at(work, 0, 0), at(work, 0, -1)];
    work.draft.woods[way[0]!] = 2;
    work.draft.ground[way[1]!] = TerrainType.Rough;
    layRoad(work, way, 3);
    expect(way.map((i) => featuresAt(work, i))).toEqual([[DIRT], [DIRT]]);
    expect(way.map((i) => work.draft.woods[i])).toEqual([0, 0]);
    expect(way.map((i) => work.draft.ground[i])).toEqual([
      undefined,
      undefined,
    ]);
    expect(work.links).toEqual([way]);
    layRoad(work, way, 1);
    layRoad(work, way, 3);
    expect(way.map((i) => featuresAt(work, i))).toEqual([[PAVED], [PAVED]]);
  });
});

describe('grade', () => {
  it('cuts until no linked hexes differ by more than a level, never filling', () => {
    const work = open();
    const { draft, links } = work;
    const path = range(6).map((k) => at(work, 0, -k));
    draft.depth[path[2]!] = 1;
    layRoad(work, path, 1);
    [0, 3, 0, 4, 6, 2].forEach((level, k) => (draft.level[path[k]!] = level));
    const before = [...draft.level];
    grade(work);
    expect(
      links.filter(([x, y]) => Math.abs(draft.level[x]! - draft.level[y]!) > 1),
    ).toEqual([]);
    expect(before.filter((level, i) => draft.level[i]! > level)).toEqual([]);
    expect(path.map((i) => draft.level[i])).toEqual([0, 1, 0, 1, 2, 2]);
  });

  it('raises the lower hex only where the higher one has water', () => {
    const work = open();
    const path = [at(work, 0, 0), at(work, 0, -1)] as const;
    work.draft.depth[path[0]] = 1;
    work.draft.level[path[0]] = 3;
    work.links.push([...path]);
    grade(work);
    expect(path.map((i) => work.draft.level[i])).toEqual([3, 2]);
  });

  it('moves the lower of two linked water hexes', () => {
    const work = open();
    const path = [at(work, 0, 0), at(work, 0, -1)] as const;
    path.forEach((i) => (work.draft.depth[i] = 1));
    work.draft.level[path[0]] = 3;
    work.links.push([...path]);
    grade(work);
    expect(path.map((i) => work.draft.level[i])).toEqual([3, 2]);
  });

  it('goes on for as many rounds as a chain of links needs', () => {
    const work = open();
    const path = range(4).map((k) => at(work, 0, -k));
    [5, 5, 5, 0].forEach((level, k) => (work.draft.level[path[k]!] = level));
    for (let k = 1; k < 4; k++) work.links.push([path[k - 1]!, path[k]!]);
    grade(work);
    expect(path.map((i) => work.draft.level[i])).toEqual([3, 2, 1, 0]);
  });

  it('leaves a step where water holds a hex above a lower one', () => {
    const work = open();
    const path = range(3).map((k) => at(work, 0, -k));
    work.draft.depth[path[0]!] = 1;
    work.draft.level[path[0]!] = 3;
    work.links.push([path[0]!, path[1]!], [path[1]!, path[2]!]);
    grade(work);
    const [a, b, c] = path.map((i) => work.draft.level[i]!);
    expect(a).toBe(3);
    expect(Math.max(a! - b!, b! - c!)).toBeGreaterThan(1);
  });
});

it('tells which hexes may be built on', () => {
  const work = open();
  const [wet, swamp, road, start, clear] = [
    at(work, 0, 0),
    at(work, 1, 0),
    at(work, 2, 0),
    at(work, 0, 5),
    at(work, 3, 0),
  ];
  work.draft.depth[wet!] = 0;
  work.draft.ground[swamp!] = TerrainType.Swamp;
  work.use[road!] = Use.Road;
  const hexes = [wet!, swamp!, road!, start!, clear!];
  expect(hexes.map((i) => free(work, i))).toEqual([
    false,
    false,
    false,
    true,
    true,
  ]);
  expect(hexes.map((i) => lot(work, i))).toEqual([
    false,
    false,
    false,
    false,
    true,
  ]);
  expect(around(work, clear!, 1)).toHaveLength(7);
  expect(around(work, at(work, 5, 0), 1)).toHaveLength(4);
});

describe('what route keeps out of', () => {
  it.each([Use.Building, Use.Tank, Use.Kept])(
    'never enters a hex in use as %i',
    (use) => {
      const work = open();
      const closed = at(work, 0, -2);
      work.use[closed] = use;
      const way = wayTo(work, at(work, 0, -5));
      expect(way.length).toBeGreaterThan(0);
      expect(way).not.toContain(closed);
    },
  );

  it('never ends in water', () => {
    const work = open();
    const wet = at(work, 0, -2);
    work.draft.depth[wet] = 0;
    expect(wayTo(work, wet)).toEqual([]);
    const dry = at(work, 0, 2);
    const way = route(work, work.centre, (i) =>
      i === wet ? 0 : i === dry ? 50 : Infinity,
    );
    expect(way.at(-1)).toBe(dry);
  });
});

describe('what a step of a road costs', () => {
  /** A way to the priced goal must be chosen just when it costs less. */
  const costs = (
    work: ISettlementWork,
    from: number,
    priced: number,
    plain: number,
    plainCost: number,
    price: number,
    avoidBridge = 1,
  ) => {
    for (const [off, chosen] of [
      [-1, plain],
      [1, priced],
    ] as const) {
      const way = route(
        work,
        from,
        (i) =>
          i === priced ? 0 : i === plain ? price - plainCost + off : Infinity,
        { avoidBridge },
      );
      expect(way.at(-1)).toBe(chosen);
    }
  };

  /** One step east to a hex that `set` changes, or one step west. */
  const step = (
    price: number,
    set: (work: ISettlementWork, i: number) => void,
  ) => {
    const work = open();
    const east = at(work, 1, 0);
    set(work, east);
    costs(work, work.centre, east, at(work, -1, 0), 10, price);
  };

  it.each([
    ['a climb of 1', 22, (w, i) => (w.draft.level[i] = 1)],
    ['a climb of 2', 60, (w, i) => (w.draft.level[i] = 2)],
    ['a climb of 3', 210, (w, i) => (w.draft.level[i] = 3)],
    ['the shore', 15, (w) => (w.draft.depth[at(w, 2, -1)] = 0)],
    ['light woods', 14, (w, i) => (w.draft.woods[i] = 1)],
    ['rough ground', 14, (w, i) => (w.draft.ground[i] = TerrainType.Rough)],
    ['heavy woods', 19, (w, i) => (w.draft.woods[i] = 2)],
    ['swamp', 19, (w, i) => (w.draft.ground[i] = TerrainType.Swamp)],
    ['paving', 16, (w, i) => (w.use[i] = Use.Paved)],
  ] as [string, number, (w: ISettlementWork, i: number) => void][])(
    'prices %s',
    (_, price, set) => step(price, set),
  );

  it('counts the shore on leaving a bridge, which is not open water', () => {
    const work = open();
    const bridged = at(work, 0, -1);
    work.draft.depth[bridged] = 2;
    work.draft.built.set(bridged, [bridge(40)]);
    work.use[bridged] = Use.Bridge;
    // Along the old bridge, 3, then off it onto the shore, 15.
    costs(work, work.centre, at(work, 0, -2), at(work, -1, 1), 10, 18);
  });

  it('prices the edge of the board', () => {
    const work = open();
    costs(work, at(work, 4, 0), at(work, 5, 0), at(work, 3, 0), 10, 18);
  });

  it('prices a bend of one hexside', () => {
    const work = open();
    // Two steps with a turn between them, or two straight ones.
    costs(work, work.centre, at(work, 1, 1), at(work, -2, 0), 20, 24);
  });

  /** Across the river along row -1, or two steps the other way. */
  const crossing = (
    price: number,
    depth: number,
    avoidBridge = 1,
  ): ISettlementWork => {
    const work = open();
    onRow(work, -1, (i) => (work.draft.depth[i] = depth));
    costs(
      work,
      work.centre,
      at(work, 0, -2),
      at(work, 0, 2),
      20,
      price,
      avoidBridge,
    );
    return work;
  };

  // Each price holds the step off the water, 10, and the ford the shore twice,
  // 5 on the way in and 5 on the way out.
  it.each([
    ['a ford', 44, 0, 1],
    ['a bridge over shallow water', 55, 1, 1],
    ['a bridge over deep water', 75, 2, 1],
    ['a bridge that is avoided twice as much', 90, 1, 2],
  ])('prices %s', (_, price, depth, avoidBridge) => {
    crossing(price, depth, avoidBridge);
  });
});

describe('a crossing', () => {
  /** Whether the road goes on as it came from every hex of it in water. */
  const bendsOnWater = (work: ISettlementWork, way: readonly number[]) => {
    const { q, r } = work.draft.board;
    return way.filter(
      (i, k) =>
        k > 0 &&
        k < way.length - 1 &&
        work.draft.depth[i] !== DRY &&
        (q[i]! - q[way[k - 1]!]! !== q[way[k + 1]!]! - q[i]! ||
          r[i]! - r[way[k - 1]!]! !== r[way[k + 1]!]! - r[i]!),
    );
  };

  it.each([0, 1])('bends on the bank, not on water of depth %i', (depth) => {
    const work = open();
    onRow(work, -2, (i) => (work.draft.depth[i] = depth));
    onRow(work, -3, (i) => (work.draft.depth[i] = depth));
    const way = wayTo(work, at(work, 2, -5));
    expect(way.length).toBeGreaterThan(0);
    expect(bendsOnWater(work, way)).toEqual([]);
  });

  it('joins an old bridge from the bank', () => {
    const work = open();
    onRow(work, -2, (i) => (work.draft.depth[i] = 1));
    const end = at(work, 0, -5);
    layRoad(work, wayTo(work, end), 1);
    const way = wayTo(work, end, at(work, 3, 0));
    const old = way.filter((i) => work.use[i] === Use.Bridge);
    expect(old).toEqual([at(work, 0, -2)]);
    expect(bendsOnWater(work, way)).toEqual([]);
  });

  it('is still found where the road has to bend on water', () => {
    const work = open();
    const path = [
      [0, 0],
      [0, -1],
      [1, -2],
      [1, -3],
    ].map(([q, r]) => at(work, q!, r!));
    work.draft.depth[path[1]!] = 0;
    work.draft.ridge = {
      crest: new Set(
        range(work.draft.board.count).filter((i) => !path.includes(i)),
      ),
      passes: new Set(),
      foot: [],
    };
    expect(wayTo(work, path.at(-1)!)).toEqual(path);
    expect(bendsOnWater(work, path)).toEqual([path[1]]);
  });
});

describe('one road, one surface', () => {
  it.each([1, 2])(
    'brings a track across water of depth %i to the strength of a paved road',
    (depth) => {
      const work = open();
      const i = at(work, 0, 0);
      work.draft.depth[i] = depth;
      layRoad(work, [i], 3);
      const under = work.draft.depth[i]!;
      layRoad(work, [i], 1);
      expect(featuresAt(work, i)).toEqual([water(under), bridge(100)]);
      layRoad(work, [i], 3);
      expect(featuresAt(work, i)).toEqual([water(under), bridge(100)]);
    },
  );

  it('leaves the ford of a track to the next track', () => {
    const work = open();
    const i = at(work, 0, 0);
    work.draft.depth[i] = 1;
    layRoad(work, [i], 3);
    layRoad(work, [i], 3);
    expect(featuresAt(work, i)).toEqual([water(0), GRAVEL]);
  });

  it('bridges a track on the ice when paved over it', () => {
    const work = open();
    const i = at(work, 0, 0);
    work.draft.depth[i] = 1;
    work.draft.ice[i] = 1;
    layRoad(work, [i], 3);
    layRoad(work, [i], 1);
    expect(featuresAt(work, i).at(-1)).toEqual(bridge(100));
  });
});

describe('layTrunks', () => {
  const laid = (work: ISettlementWork, road: 1 | 3 | 4, exits: number) =>
    layTrunks(work, { road, exits });

  it('lets the roads leave by different hexes of an edge', () => {
    const ends = new Set(
      range(20).map((seed) => {
        const work = { ...open(), random: new SeededRandom(seed) };
        laid(work, 3, 1);
        return work.links.at(-1)![1];
      }),
    );
    expect(ends.size).toBeGreaterThanOrEqual(3);
  });

  it.each([
    [4, [4, 4, 3]],
    [1, [1, 1, 1]],
  ] as const)(
    'lays the first two roads of level %i and the third to match',
    (road, levels) => {
      const work = open();
      laid(work, road, 3);
      const { links, centre } = work;
      const ends = links
        .filter((_, k) => k === links.length - 1 || links[k + 1]![0] === centre)
        .map(([, end]) => end);
      expect(ends.map((i) => featuresAt(work, i)[0]!.level)).toEqual(levels);
    },
  );

  it('says how many of the asked roads it laid', () => {
    expect(laid(open(), 1, 4)).toBe(4);
    const work = open();
    onRow(work, 5, (i) => (work.use[i] = Use.Kept));
    expect(laid(work, 1, 4)).toBe(3);
  });
});

describe('the roads of a town in a river valley of radius 12', () => {
  /** Roads of 40 valleys, laid from the dry hex nearest the middle. */
  const towns = range(40).map((n) => {
    const draft = makeGround(SITE, 12, new SeededRandom(n + 1));
    const dry = (i: number) => draft.depth[i] === DRY;
    const work = placeOn(draft, nearestTo(draft.board, 0, 0, dry));
    const height = [...draft.level];
    layTrunks(work, { road: 1, exits: 4 });
    return { work, height };
  });
  const mean = (of: (town: (typeof towns)[number]) => number) =>
    towns.reduce((sum, town) => sum + of(town), 0) / towns.length;
  const roadHexes = ({ work }: (typeof towns)[number]) =>
    range(work.draft.board.count).filter((i) => work.use[i] !== Use.Free);

  // Means of 400 seeds, and of the ten blocks of 40 among them: 4.14 edge hexes
  // (3.98 to 4.35), share 0.076 (0.074 to 0.078), climbs 0.25 (0.23 to 0.26),
  // 1.64 bridge hexes (1.45 to 1.85). With the ground left out of the price of a
  // road they are 2.92, 0.061, 0.41 and 3.83.
  it('reach the edge in several places and take little of the board', () => {
    expect(
      mean(
        (t) => roadHexes(t).filter((i) => t.work.draft.board.onEdge[i]).length,
      ),
    ).toBeGreaterThanOrEqual(3.5);
    const share = mean((t) => roadHexes(t).length / t.work.draft.board.count);
    expect(share).toBeGreaterThanOrEqual(0.065);
    expect(share).toBeLessThanOrEqual(0.09);
  });

  it('give way to the ground: few climbs before any levelling', () => {
    const climbs = mean(
      ({ work, height }) =>
        work.links.filter(([x, y]) => height[x] !== height[y]).length /
        work.links.length,
    );
    expect(climbs).toBeLessThanOrEqual(0.3);
  });

  it('cross the river on few bridges', () => {
    const bridges = mean(
      (t) => roadHexes(t).filter((i) => t.work.use[i] === Use.Bridge).length,
    );
    expect(bridges).toBeGreaterThanOrEqual(1);
    expect(bridges).toBeLessThanOrEqual(2.5);
  });
});

describe('roads out of a town', () => {
  /** Road hexes that touch two others that touch each other. */
  const rings = (work: ISettlementWork) => {
    const { near, count } = work.draft.board;
    const road = (i: number) =>
      work.use[i] === Use.Road || work.use[i] === Use.Bridge;
    return range(count).filter(
      (i) =>
        road(i) &&
        near[i]!.some(
          (a) =>
            road(a) && near[a]!.some((b) => road(b) && near[i]!.includes(b)),
        ),
    );
  };
  /** Five roads from (q, 0) on flat ground, with an old road down the middle. */
  const trunks = (q: number, clearForks: boolean, apart: number) =>
    range(10).map((seed) => {
      const draft = newDraft(SITE, 12, new SeededRandom(1));
      const work = {
        ...placeOn(draft, draft.board.at(q, 0)),
        random: new SeededRandom(seed),
      };
      layRoad(
        work,
        range(25).map((k) => at(work, 0, 12 - k)),
        1,
      );
      layTrunks(work, { road: 1, exits: 5, clearForks, apart });
      return work;
    });

  it('never have three hexes side by side when their forks are to be clear', () => {
    expect(trunks(3, true, 0).flatMap(rings)).toEqual([]);
    expect(trunks(3, false, 0).flatMap(rings).length).toBeGreaterThan(0);
  });

  it('leave sideways as far from other ends as they are told', () => {
    for (const work of trunks(0, true, 6)) {
      const { board } = work.draft;
      const ends = range(board.count).filter(
        (i) => board.onEdge[i] && work.use[i] === Use.Road,
      );
      expect(ends.length).toBeGreaterThan(2);
      for (const x of ends)
        for (const y of ends)
          if (x !== y) expect(hexGap(board, x, y)).toBeGreaterThanOrEqual(6);
    }
  });

  it('tell whether wheels get to both edges and back', () => {
    const work = open();
    const way = range(11).map((k) => at(work, 0, 5 - k));
    layRoad(work, way.slice(0, 9), 1);
    expect(roadsReach(work, [5])).toBe(true);
    expect(roadsReach(work, [5, -5])).toBe(false);
    paveGround(work, way.slice(9));
    expect(roadsReach(work, [5, -5])).toBe(true);
    work.draft.level[way[8]!] = 3;
    expect(roadsReach(work, [5, -5])).toBe(false);
  });
});
