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
import { grade, layRoad, layTrunks, route } from '../settlement/roads';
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

  it('leaves a track on the ice, and bridges it when paved', () => {
    const ice = { type: TerrainType.Ice, level: 1 };
    for (const [level, built] of [
      [3, []],
      [1, [bridge(100)]],
    ] as const) {
      const work = open();
      const i = at(work, 0, 0);
      work.draft.depth[i] = 1;
      work.draft.ice[i] = 1;
      layRoad(work, [i], level);
      expect(featuresAt(work, i)).toEqual([water(1), ice, ...built]);
      expect(work.use[i]).toBe(Use.Bridge);
    }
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
