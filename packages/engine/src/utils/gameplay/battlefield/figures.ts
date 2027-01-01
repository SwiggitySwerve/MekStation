/** What is measured on a finished map and shown. No figure refuses a map. */
import {
  FIGURE_WARNINGS,
  type FigureWarning,
  type GroundMove,
  GROUND_MOVES,
  type IBattlefieldFigures,
  type MapSide,
  type PerMove,
} from '@/types/battlefield/Battlefield';
import { type IHexTerrain, TerrainType } from '@/types/gameplay/TerrainTypes';
import { type IBoardSize } from '@/utils/gameplay/boardShape';
import { calculateLOS } from '@/utils/gameplay/lineOfSight';
import { maximumBuildingHeight } from '@/utils/gameplay/lineOfSight.terrain';

import { coordOf } from './board';
import {
  crossingGround,
  type ICrossingGround,
  isClosed,
  routesAcross,
  spread,
  type StartRows,
} from './crossing';

/** Ways across are counted up to this many. */
const ROUTES_COUNTED = 3;

/** Lengths of the sampled lines of sight, in hexes. */
const SIGHT_STEPS = [3, 6, 9, 12, 15] as const;
/** The longest length is left out of the blocked share. */
const SHARE_STEPS = 4;

/** Terrain that gives cover to who stands in it. */
const COVER: ReadonlySet<TerrainType> = new Set([
  TerrainType.LightWoods,
  TerrainType.HeavyWoods,
  TerrainType.Jungle,
  TerrainType.HeavyIndustrial,
]);

/**
 * For each side the neighbours that count as cover towards the other, as places
 * in AXIAL_DIRECTION_DELTAS. The south side's are those of the north turned
 * half round.
 */
const AHEAD = { north: [3, 2, 4], south: [0, 1, 5] } as const;

/** A hex closed to walkers or to vehicles: nothing is measured there. */
const unused = ({ features }: ICrossingGround, i: number): boolean =>
  isClosed(features[i]!, 'walk') || isClosed(features[i]!, 'wheeled');

const perMove = (value: (move: GroundMove) => number): PerMove =>
  Object.fromEntries(
    GROUND_MOVES.map((move) => [move, value(move)]),
  ) as PerMove;

/** What the cheapest way to one of the hexes `to` costs. */
const cheapest = (paid: Float64Array, to: readonly number[]): number =>
  to.reduce((least, i) => Math.min(least, paid[i]!), Infinity);

/**
 * The cheapest way across of each way of moving, taken from the worse side, and
 * the largest share by which one side's walk to the middle rows is longer,
 * with the side that walks longer.
 */
function crossings({ board, moves }: ICrossingGround) {
  let walkDifference = 0;
  let walkBehind: MapSide = 'north';
  const crossing = perMove((move) => {
    const { steps, starts } = moves[move];
    const north = spread(board, steps, starts.north);
    const south = spread(board, steps, starts.south);
    let fromNorth = 0;
    let fromSouth = 0;
    for (let i = 0; i < board.count; i++)
      if (
        Math.abs(board.r[i]!) <= 1 &&
        north[i]! < Infinity &&
        south[i]! < Infinity
      ) {
        fromNorth += north[i]!;
        fromSouth += south[i]!;
      }
    const longer = Math.max(fromNorth, fromSouth);
    const share = longer > 0 ? Math.abs(fromNorth - fromSouth) / longer : 0;
    if (share > walkDifference) {
      walkDifference = share;
      walkBehind = fromNorth > fromSouth ? 'north' : 'south';
    }
    return Math.max(
      cheapest(north, starts.south),
      cheapest(south, starts.north),
    );
  });
  return { crossing, walkDifference, walkBehind };
}

/**
 * How the ground each side holds differs: the share of hexes with cover and the
 * mean height, from two rows off the middle to two behind the start row.
 */
function sideDifferences(ground: ICrossingGround) {
  const { board, features, elevation, rows } = ground;
  const top = (i: number) =>
    elevation[i]! + maximumBuildingHeight(features[i]!);
  const sides = {
    north: { hexes: 0, covered: 0, height: 0 },
    south: { hexes: 0, covered: 0, height: 0 },
  };
  for (let i = 0; i < board.count; i++) {
    const out = Math.abs(board.r[i]!);
    const name = board.r[i]! > 0 ? 'south' : 'north';
    if (out < 2 || out > Math.abs(rows[name]) + 2 || unused(ground, i))
      continue;
    const side = sides[name];
    side.hexes++;
    side.height += elevation[i]!;
    if (
      features[i]!.some(({ type }) => COVER.has(type)) ||
      AHEAD[name].some((k) => {
        const next = board.beside[i * 6 + k]!;
        return next >= 0 && top(next) > elevation[i]!;
      })
    )
      side.covered++;
  }
  const { north, south } = sides;
  const both = north.hexes > 0 && south.hexes > 0;
  /** How much more the south has than the north, on average. */
  const gap = (of: 'covered' | 'height') =>
    both ? south[of] / south.hexes - north[of] / north.hexes : 0;
  const less = (of: 'covered' | 'height'): MapSide =>
    gap(of) < 0 ? 'south' : 'north';
  return {
    coverDifference: Math.abs(gap('covered')),
    heightDifference: Math.abs(gap('height')),
    coverBehind: less('covered'),
    heightBehind: less('height'),
  };
}

/** A step along a bearing, turned by sixths of a circle. */
const turn = (q: number, r: number, sixths: number): [number, number] => {
  for (let k = 0; k < sixths; k++) [q, r] = [-r, q + r];
  return [q, r];
};

/**
 * Sight between standing 'Mechs from an even lattice of open hexes, on bearings
 * off the hex rows so that one straight street does not stand for them all.
 */
function sight(ground: ICrossingGround) {
  const { board, grid } = ground;
  const seen = SIGHT_STEPS.map(() => ({ lines: 0, blocked: 0 }));
  const pitch = board.sizeClass >= 12 ? 5 : board.sizeClass >= 8 ? 4 : 3;
  for (let i = 0; i < board.count; i++) {
    if (board.q[i]! % pitch !== 0 || board.r[i]! % pitch !== 0) continue;
    if (unused(ground, i)) continue;
    for (let k = 0; k < 6; k++)
      for (const [s, length] of SIGHT_STEPS.entries()) {
        const aside = Math.round(length * (k % 2 ? 0.3 : 0.6));
        const [dq, dr] = turn(length, -aside, k);
        const j = board.at(board.q[i]! + dq, board.r[i]! + dr);
        if (j < 0) break;
        if (unused(ground, j)) continue;
        seen[s]!.lines++;
        if (!calculateLOS(coordOf(board, i), coordOf(board, j), grid).hasLOS)
          seen[s]!.blocked++;
      }
  }

  const counted = seen.slice(0, SHARE_STEPS);
  const lines = counted.reduce((sum, at) => sum + at.lines, 0);
  const blocked = counted.reduce((sum, at) => sum + at.blocked, 0);

  // Between the two sampled lengths around the half. Under 6 lines say nothing.
  let halfBlockedRange: number = SIGHT_STEPS[SIGHT_STEPS.length - 1]!;
  let below = { length: 0, share: 0 };
  for (const [s, length] of SIGHT_STEPS.entries()) {
    const { lines, blocked } = seen[s]!;
    if (lines < 6) continue;
    const share = blocked / lines;
    if (share >= 0.5) {
      halfBlockedRange =
        below.length +
        ((length - below.length) * (0.5 - below.share)) / (share - below.share);
      break;
    }
    below = { length, share };
  }
  return { sightBlocked: lines ? blocked / lines : 0, halfBlockedRange };
}

/** Share of the pairs of opposing hexes a walker may start in with sight. */
export function startsInSight({ board, grid, moves }: ICrossingGround): number {
  const { north, south } = moves.walk.starts;
  let seen = 0;
  for (const from of north)
    for (const to of south)
      if (calculateLOS(coordOf(board, from), coordOf(board, to), grid).hasLOS)
        seen++;
  return seen / Math.max(1, north.length * south.length);
}

/** The figures of a map with the sides on their usual rows, or on `rows`. */
export function battlefieldFigures(
  hexes: readonly IHexTerrain[],
  size: IBoardSize,
  rows?: StartRows,
): IBattlefieldFigures {
  const ground = crossingGround(hexes, size, rows);
  const { board, moves } = ground;
  const { walkBehind, ...walks } = crossings(ground);
  const { coverBehind, heightBehind, ...sides } = sideDifferences(ground);
  return {
    behind: {
      walkDifference: walkBehind,
      coverDifference: coverBehind,
      heightDifference: heightBehind,
    },
    startHexes: {
      north: perMove((move) => moves[move].room.north),
      south: perMove((move) => moves[move].room.south),
    },
    routes: perMove((move) => routesAcross(board, moves[move], ROUTES_COUNTED)),
    ...walks,
    ...sides,
    ...sight(ground),
    // Left out of a hexagon, whose figures stay as they were.
    ...(size.halfWidth !== undefined && {
      startsInSight: startsInSight(ground),
    }),
  };
}

/** The figures that are past their warning number; on the number is none. */
export const figureWarnings = (figures: IBattlefieldFigures): FigureWarning[] =>
  (Object.keys(FIGURE_WARNINGS) as FigureWarning[]).filter(
    (name) => figures[name] > FIGURE_WARNINGS[name],
  );

/**
 * Of a climb the levels from the lower start row to the higher one, by the
 * middle hex of each in order of height, and what the cheapest way up costs.
 */
export function climbFigures(
  hexes: readonly IHexTerrain[],
  size: IBoardSize,
  rows?: StartRows,
): Pick<IBattlefieldFigures, 'startRise' | 'wayUp'> {
  const ground = crossingGround(hexes, size, rows);
  const { board, elevation, moves } = ground;
  const middle = (row: number): number => {
    const levels = Array.from(elevation)
      .filter((_, i) => board.r[i] === row)
      .toSorted((a, b) => a - b);
    return levels[levels.length >> 1]!;
  };
  const rise = middle(ground.rows.north) - middle(ground.rows.south);
  const [foot, top] =
    rise < 0 ? (['north', 'south'] as const) : (['south', 'north'] as const);
  return {
    startRise: Math.abs(rise),
    wayUp: perMove((move) => {
      const { steps, starts } = moves[move];
      return cheapest(spread(board, steps, starts[foot]), starts[top]);
    }),
  };
}
