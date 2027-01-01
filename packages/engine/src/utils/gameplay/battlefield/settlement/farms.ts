/**
 * Farms: a yard with a house, a barn and perhaps a fuel tank at the end of a
 * track of its own. Farmland is farms between fields, without a middle; a
 * village and a large town have a few at their edge.
 */
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  ROAD_LEVEL_DIRT,
  ROAD_LEVEL_GRAVEL,
} from '@/utils/gameplay/movement/terrainRules';

import { hexGap } from '../board';
import { stepsOn } from '../crossing';
import { hexesOf, isStart, pick, range } from '../draft';
import { mainGround } from '../lanes';
import { chooseCentres, isBetween } from './centre';
import { layFields } from './fields';
import { stamp } from './houses';
import { pocketsOf } from './pockets';
import {
  type RoadLevel,
  grade,
  inTriangle,
  isRoad,
  layRoad,
  layTrunks,
  linkTouching,
  paveGround,
  route,
  wayFaults,
} from './roads';
import {
  type ISettlementWork,
  Use,
  isWater,
  lot,
  rowsOff,
  strip,
} from './site';
import {
  type Streets,
  layStreets,
  meshPieces,
  nearestStreet,
  streetsOf,
} from './streets';

/**
 * The tracks looked for, the best first: fewest and most hexes, the yard's
 * middle and the road included, most hexes of water it crosses, and whether it
 * joins only at a bend, where no three road hexes lie side by side.
 */
const TRACKS = [
  { least: 4, most: 7, wet: 0, clean: true },
  { least: 4, most: 7, wet: 0, clean: false },
  { least: 3, most: 11, wet: 2, clean: false },
] as const;
type Track = (typeof TRACKS)[number];
/** Strength of the blast of a small tank; it reaches a tenth of it in hexes. */
const SMALL_TANK = 20;
/** Share of the farms with a tank. */
const TANKS = 0.35;
/** Rows off a start row: a tank's blast, and the ground units start on. */
const TANK_OFF = 3;
const BEHIND_START = 4;

/** Where farms stand. */
export interface IFarms {
  readonly count: number;
  /** Hexes the middle of a yard may be. */
  readonly may: (i: number) => boolean;
  /**
   * Fewest steps between the middles of two yards, as wished and where too few
   * farms find room so.
   */
  readonly apart: readonly number[];
  /** Farms for which marsh is drained where dry ground has room for fewer. */
  readonly drainFor?: number;
}

/**
 * Whether a yard may lie here: between the start rows or well behind them, on
 * dry ground or, drained, on marsh as well.
 */
function roomAt(work: ISettlementWork, i: number, drained: boolean): boolean {
  const { board, level, ridge } = work.draft;
  const { north, south } = board.rows;
  const r = board.r[i]!;
  const inside = r > north + 1 && r < south - 1;
  const behind = r <= north - BEHIND_START || r >= south + BEHIND_START;
  return (
    (inside || behind) &&
    board.near[i]!.every((j) => !board.onEdge[j]) &&
    !board.onEdge[i] &&
    [i, ...board.near[i]!].every(
      (j) =>
        (drained
          ? work.use[j] === Use.Free && !isWater(work, j) && !isStart(board, j)
          : lot(work, j)) &&
        !work.draft.built.has(j) &&
        !ridge?.crest.has(j) &&
        Math.abs(level[j]! - level[i]!) <= 1,
    )
  );
}

/**
 * The track from a yard to the nearest road: a step of a level at most
 * between two hexes and off other yards. Nothing where there is none so short.
 */
function trackFrom(
  work: ISettlementWork,
  yard: number,
  { least, most, wet, clean }: Track,
): number[] | undefined {
  const { level } = work.draft;
  const path = route(
    work,
    yard,
    (i) => (i !== yard && isRoad(work, i) ? 0 : Infinity),
    { track: true, clearForks: true },
  );
  const fits =
    path.length >= least &&
    path.length <= most &&
    !(clean && inTriangle(work, path.at(-2)!, path.at(-3))) &&
    path.every(
      (i, k) =>
        !work.draft.board.onEdge[i] &&
        (k === 0 || Math.abs(level[i]! - level[path[k - 1]!]!) <= 1),
    );
  const water = path.filter((i) => isWater(work, i));
  // The paved hex beside a straight road, its last but one, has to be dry.
  return fits && water.length <= wet && !isWater(work, path.at(-2)!)
    ? path
    : undefined;
}

/** Puts a small fuel tank on a hex. */
function placeTank(work: ISettlementWork, i: number): void {
  const { q, r } = work.draft.board;
  work.use[i] = Use.Tank;
  strip(work, i);
  work.draft.built.set(i, [
    {
      type: TerrainType.Building,
      level: 1,
      constructionFactor: 15,
      fuelTankElevation: 1,
      fuelTankId: `fuel_tank-${q[i]}-${r[i]}`,
      fuelTankMagnitude: SMALL_TANK,
    },
  ]);
}

/** The pairs of neighbouring hexes of one level in a yard, off its track. */
function barnsOf(
  { draft: { board, level } }: ISettlementWork,
  yard: number,
  track: readonly number[],
): number[][] {
  const ring = board.near[yard]!.filter((i) => !track.includes(i));
  return ring.flatMap((a) =>
    ring
      .filter(
        (b) => b > a && board.near[a]!.includes(b) && level[a] === level[b],
      )
      .map((b) => [a, b]),
  );
}

/**
 * The buildings of a yard around the end of its track: one of these barns, a
 * house apart from it and sometimes a tank; the rest stays open.
 */
function buildYard(
  work: ISettlementWork,
  yard: number,
  barns: readonly number[][],
): void {
  const { random, use, draft } = work;
  const { board, site } = draft;
  const ring = board.near[yard]!.filter((i) => use[i] === Use.Free);
  const barn = pick(random, barns);
  const rest = ring.filter((i) => !barn.includes(i));
  const apart = rest.filter(
    (i) => !board.near[i]!.some((n) => barn.includes(n)),
  );
  const house = pick(random, apart.length > 0 ? apart : rest);
  const high = site.style !== 'dry' && random.next() < 0.5;
  stamp(work, barn, high ? 2 : 1, 20 + random.nextInt(6));
  stamp(work, [house], 1, 15 + random.nextInt(6));
  const open = rest.filter((i) => i !== house);
  const tanks = open.filter((i) => rowsOff(work, i) >= TANK_OFF);
  if (random.next() < TANKS && tanks.length > 0)
    placeTank(work, pick(random, tanks));
  for (const i of open)
    if (use[i] === Use.Free) {
      strip(work, i);
      use[i] = Use.Kept;
    }
}

/**
 * Lays farms in drawn places, each with a dirt track to a road that is there.
 * Tracks that join at a bend are taken first; one that meets a straight road
 * gets a paved hex beside it, as the roads of a town do. Returns the middles of
 * the yards.
 */
export function layFarms(
  work: ISettlementWork,
  { count, may, apart, drainFor = 0 }: IFarms,
): number[] {
  const { draft, random } = work;
  const { board } = draft;
  const yards: number[] = [];
  let pockets = pocketsOf(work);
  const ringOf = (yard: number, track: readonly number[]) =>
    board.near[yard]!.filter((i) => !track.includes(i));
  const wishes = apart.flatMap((steps) =>
    TRACKS.map((track) => ({ track, steps })),
  );
  const layOn = (drained: boolean, most: number) => {
    if (yards.length >= most) return;
    const spots = range(board.count)
      .filter((i) => may(i) && roomAt(work, i, drained))
      .map((i) => ({ i, at: random.next() }))
      .toSorted((x, y) => x.at - y.at)
      .map(({ i }) => i);
    for (const wish of wishes)
      for (const yard of spots) {
        if (yards.length >= most) return;
        if (yards.some((y) => hexGap(board, y, yard) < wish.steps)) continue;
        if (!roomAt(work, yard, drained)) continue;
        const track = trackFrom(work, yard, wish.track);
        if (!track) continue;
        const barns = barnsOf(work, yard, track);
        if (barns.length === 0) continue;
        // The whole ring as if built on, whatever of it stays open.
        if (!pockets.close(ringOf(yard, track), 'building')) continue;
        layRoad(work, track, ROAD_LEVEL_DIRT);
        buildYard(work, yard, barns);
        const beside = track
          .slice(0, -1)
          .filter((i) => !isWater(work, i) && inTriangle(work, i));
        paveGround(work, beside);
        pockets = pocketsOf(work);
        yards.push(yard);
      }
  };
  layOn(false, count);
  layOn(true, drainFor);
  return yards;
}

/** The farms outside a village or town on a map that has the room. */
export function layEdgeFarms(work: ISettlementWork, middle: number): void {
  const { board } = work.draft;
  layFarms(work, {
    count: board.radius < 17 ? 1 : 2,
    may: (i) => hexGap(board, i, middle) > work.reach + 3,
    apart: [8],
  });
}

/** Plans drawn for the lane through farmland. */
const PLANS = 24;

/**
 * The lane the farms lie along: one winding road through the middle of the map,
 * whose bends are where tracks can join. The longest of some drawn ones.
 */
function countryLane(
  work: ISettlementWork,
): { readonly streets: Streets; readonly middle: number } | undefined {
  const { draft, random } = work;
  const { board } = draft;
  const centres = chooseCentres(work, 6, false);
  let best: { streets: Streets; middle: number } | undefined;
  for (let n = 0; n < PLANS && centres.length > 0; n++) {
    const middle = centres[n % centres.length]!;
    const sides = [2 + random.nextInt(2), 2 + random.nextInt(3)] as const;
    const heading = random.nextInt(6);
    const pieces = meshPieces(
      work,
      {
        from: middle,
        heading,
        long: (family) => sides[family === 0 ? 0 : 1],
      },
      {
        may: (i) =>
          hexGap(board, i, middle) <= board.radius * 0.6 && isBetween(work, i),
        span: 0,
      },
    ).filter(({ family, j }) => family !== 2 && j === 0);
    const streets = streetsOf(pieces, middle, () => true);
    if (streets.size > (best?.streets.size ?? 0)) best = { streets, middle };
  }
  return best;
}

/** Fewest farms of farmland. */
export const LEAST_FARMS = 3;

/**
 * Builds farmland and says what it lacks: three farms, or ways to drive and
 * walk.
 *
 * @throws RangeError for a place under a seal, where nobody farms.
 */
export function buildFarmland(work: ISettlementWork): string[] {
  const { draft, random } = work;
  const { board, site } = draft;
  if (site.style === 'sealed')
    throw new RangeError('Farmland cannot be laid out under a seal.');
  const before = mainGround(board, stepsOn(hexesOf(draft), board.size, 'walk'));
  const road = pick<RoadLevel>(random, [ROAD_LEVEL_DIRT, ROAD_LEVEL_GRAVEL]);
  const lane = countryLane(work);
  if (!lane) return ['No road fits on this ground.'];
  layStreets(work, lane.streets, road);
  work.centre = nearestStreet(work, lane.streets, lane.middle);
  layTrunks(work, {
    road,
    exits: board.radius < 12 ? 3 : 4,
    clearForks: true,
    apart: board.radius * 0.7,
  });
  linkTouching(work);
  grade(work);
  const wanted = Math.round(board.radius / 3) + random.nextInt(2);
  const farms = layFarms(work, {
    count: Math.min(7, Math.max(LEAST_FARMS, wanted)),
    may: () => true,
    apart: board.radius < 12 ? [6, 4] : [7],
    drainFor: LEAST_FARMS,
  });
  layFields(work, {
    may: () => true,
    share: 0.78,
    fallow: 0.08,
    orchards: 0.12,
    wide: [3, 4, 5],
    long: [4, 5, 5],
  });
  return [
    ...(farms.length < LEAST_FARMS
      ? [`The farmland has ${farms.length} of ${LEAST_FARMS} farms.`]
      : []),
    ...wayFaults(work, 'farmland', before),
  ];
}
