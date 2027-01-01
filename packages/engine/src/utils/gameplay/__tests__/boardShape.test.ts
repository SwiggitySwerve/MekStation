/** Which hexes a board has, and which edge is which (`boardShape.ts`). */
import type { IHexCoordinate } from '@/types/gameplay';
import type { MapEdge } from '@/types/gameplay/GameSessionStatusEvents';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { holdsFireToLeave } from '@/engine/aiHoldFire';
import { toAIUnitState } from '@/engine/GameEngine.helpers';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { resolveEdge } from '@/simulation/ai/RetreatAI';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { Facing, TerrainType } from '@/types/gameplay';

import {
  boardHexes,
  hexagonOf,
  type IBoardSize,
  isOnBoard,
  sizeOfGrid,
  stepsToEdge,
} from '../boardShape';
import { startRowOf } from '../deployRows';
import { createHexGrid } from '../hexGrid';
import { coordToKey, hexDistance } from '../hexMath';
import { hasReachedEdge } from '../mapEdge';
import {
  isOfferedSize,
  RECTANGLE_SIZES,
  rectangleOf,
  rectanglesOf,
  shapeOf,
  SUPPORTED_MAP_RADII,
} from '../mapRadii';
import { terrainStringFromFeatures } from '../terrainEncoding';

const {
  long: LONG,
  wide: WIDE,
  greatLong: GREAT_LONG,
  greatWide: GREAT_WIDE,
} = RECTANGLE_SIZES;
const EDGES: readonly MapEdge[] = ['north', 'south', 'east', 'west'];
const RECTANGLES = [
  ['Long', LONG, 877],
  ['Wide', WIDE, 851],
  ['Great Long', GREAT_LONG, 1527],
  ['Great Wide', GREAT_WIDE, 1513],
] as const;

/** The hexes of each row, from west to east. */
function rowsOf(size: IBoardSize): ReadonlyMap<number, IHexCoordinate[]> {
  return Map.groupBy(
    boardHexes(size).toSorted((a, b) => a.q - b.q),
    ({ r }) => r,
  );
}

describe('a hexagon', () => {
  const radii = Array.from({ length: 50 }, (_, index) => index + 1);

  it.each(radii)('of radius %i is the board it always was', (radius) => {
    const size = hexagonOf(radius);
    const hexes: IHexCoordinate[] = [];
    const wrong: unknown[] = [];
    for (let q = -radius - 1; q <= radius + 1; q++)
      for (let r = -radius - 1; r <= radius + 1; r++) {
        const on =
          Math.abs(q) <= radius &&
          Math.abs(r) <= radius &&
          Math.abs(q + r) <= radius;
        if (on) hexes.push({ q, r });
        const steps = {
          north: r + radius,
          south: radius - r,
          east: radius - q,
          west: q + radius,
        };
        if (
          isOnBoard(size, { q, r }) !== on ||
          EDGES.some(
            (edge) => stepsToEdge(size, { q, r }, edge) !== steps[edge],
          )
        )
          wrong.push({ q, r });
      }
    expect(wrong).toEqual([]);
    expect(boardHexes(size)).toEqual(hexes);
    expect([...createHexGrid({ radius }).hexes.keys()]).toEqual(
      hexes.map(coordToKey),
    );
  });
});

describe.each(RECTANGLES)('%s', (_name, size, count) => {
  const { radius, halfWidth } = size;

  it('is a rectangle between two straight start rows', () => {
    expect(boardHexes(size)).toHaveLength(count);
    const rows = rowsOf(size);
    expect(rows.size).toBe(2 * radius + 1);
    for (const [r, row] of rows) {
      expect(row).toHaveLength(2 * halfWidth + (r % 2 === 0 ? 1 : 0));
      // Straight: the middle of each row lies on the middle of the board.
      expect((row[0]!.q + row.at(-1)!.q) / 2 + r / 2).toBeCloseTo(0);
    }
    for (const hex of boardHexes(size)) {
      expect(stepsToEdge(size, hex, 'north')).toBe(hex.r + radius);
      expect(stepsToEdge(size, hex, 'south')).toBe(radius - hex.r);
    }
  });

  it('ends in the west and the east with one hex of each row', () => {
    for (const row of rowsOf(size).values()) {
      const away = row.map((_, index) => index);
      expect(row.map((hex) => stepsToEdge(size, hex, 'west'))).toEqual(away);
      expect(row.map((hex) => stepsToEdge(size, hex, 'east'))).toEqual(
        away.toReversed(),
      );
    }
  });

  it('says of every hex around it whether it is on the board', () => {
    const on = new Set(boardHexes(size).map(coordToKey));
    for (let q = -60; q <= 60; q++)
      for (let r = -60; r <= 60; r++)
        if (isOnBoard(size, { q, r }) !== on.has(coordToKey({ q, r })))
          throw new Error(`Wrong at ${q},${r}`);
  });

  it('is the board of its grid', () => {
    const grid = createHexGrid(size);
    expect([...grid.hexes.keys()]).toEqual(boardHexes(size).map(coordToKey));
    expect(sizeOfGrid(grid)).toEqual(size);
  });

  it('starts both sides two rows from its ends', () => {
    expect(startRowOf('player', size)).toBe(radius - 2);
    expect(startRowOf('opponent', size)).toBe(2 - radius);
  });
});

it('reads a grid without a half width as a hexagon', () => {
  expect(sizeOfGrid(createHexGrid({ radius: 8 }))).toStrictEqual({
    radius: 8,
    halfWidth: undefined,
  });
});

it('has two sizes of Long and of Wide, and the other shape takes the same step', () => {
  expect(rectanglesOf('long')).toEqual([LONG, GREAT_LONG]);
  expect(rectanglesOf('wide')).toEqual([WIDE, GREAT_WIDE]);
  for (const size of [LONG, GREAT_LONG]) expect(shapeOf(size)).toBe('long');
  for (const size of [WIDE, GREAT_WIDE]) expect(shapeOf(size)).toBe('wide');
  expect(rectangleOf('wide', GREAT_LONG)).toEqual(GREAT_WIDE);
  expect(rectangleOf('long', GREAT_WIDE)).toEqual(GREAT_LONG);
  expect(rectangleOf('wide', LONG)).toEqual(WIDE);
  expect(rectangleOf('long', WIDE)).toEqual(LONG);
  // A hexagon has no step of theirs, the largest neither.
  expect(rectangleOf('long', { radius: 17 })).toEqual(LONG);
});

it('offers the four hexagons and the four rectangles, and nothing else', () => {
  for (const size of [
    ...SUPPORTED_MAP_RADII.map(hexagonOf),
    LONG,
    WIDE,
    GREAT_LONG,
    GREAT_WIDE,
  ])
    expect(isOfferedSize(size)).toBe(true);
  for (const size of [
    hexagonOf(LONG.radius),
    hexagonOf(WIDE.radius),
    { radius: LONG.radius, halfWidth: WIDE.halfWidth },
    { radius: 8, halfWidth: LONG.halfWidth },
    hexagonOf(GREAT_LONG.radius),
    { radius: GREAT_WIDE.radius, halfWidth: WIDE.halfWidth },
  ])
    expect(isOfferedSize(size)).toBe(false);
});

describe('a computer unit on Wide', () => {
  const TANK = 'vehicles/Vedette Medium Tank';
  const tank = catalogBattle(TANK, 6, TANK).session.getSession().currentState
    .units.attacker!;

  /** Where the retreating tank ends each turn until it stands on its edge. */
  function retreat(
    edge: 'east' | 'west',
    start: IHexCoordinate,
    seed: number,
    {
      pond,
      facing,
      runMP,
    }: { pond?: IHexCoordinate; facing: Facing; runMP: number },
  ): readonly IHexCoordinate[] {
    const grid = createHexGrid(WIDE);
    const terrain = terrainStringFromFeatures([
      { type: TerrainType.Water, level: 2 },
      { type: TerrainType.Ice, level: 1 },
    ]);
    if (pond)
      for (const [key, hex] of grid.hexes)
        if (hexDistance(hex.coord, pond) <= 1)
          grid.hexes.set(key, { ...hex, terrain });
    const bot = new BotPlayer(new SeededRandom(seed));
    const stops = [start];
    let unit = {
      ...tank,
      position: start,
      facing,
      isRetreating: true,
      retreatTargetEdge: edge,
    };
    while (!hasReachedEdge(unit.position, edge, WIDE) && stops.length < 12) {
      const move = bot.playMovementPhase(
        toAIUnitState(unit, [], 4),
        grid,
        { walkMP: runMP - 1, runMP, jumpMP: 0 },
        [],
      );
      if (!move) break;
      const { to, facing: turned } = move.payload;
      unit = { ...unit, position: to, facing: turned };
      stops.push(to);
    }
    return stops;
  }

  const seeds = [1, 2, 3, 4, 5, 6, 7, 8];

  it.each([
    // Straight ahead leads along the board as much as towards the side.
    ['west', { q: 1, r: 4 }, -1, Facing.Southwest],
    ['east', { q: -1, r: -4 }, 1, Facing.Northeast],
  ] as const)(
    'retreats %s straight to the side and not to the open field',
    (edge, start, side, facing) => {
      for (const seed of seeds) {
        const stops = retreat(edge, start, seed, { facing, runMP: 6 });
        const last = stops.at(-1)!;
        expect(isOnBoard(WIDE, last)).toBe(true);
        expect(isOnBoard(WIDE, { q: last.q + side, r: last.r })).toBe(false);
        expect(stops.length - 1).toBe(4);
      }
    },
  );

  it('retreats round a frozen pond to the side', () => {
    for (const seed of seeds) {
      const stops = retreat('west', { q: 2, r: 3 }, seed, {
        pond: { q: -12, r: 4 },
        facing: Facing.North,
        runMP: 4,
      });
      const last = stops.at(-1)!;
      expect(isOnBoard(WIDE, { q: last.q - 1, r: last.r })).toBe(false);
      expect(stops.length - 1).toBe(7);
    }
  });

  it('names the nearest edge by the sides of the rectangle', () => {
    const nearest = (hex: IHexCoordinate, size: IBoardSize) =>
      resolveEdge({ retreatEdge: 'nearest' }, hex, size);
    expect(nearest({ q: 9, r: 2 }, WIDE)).toBe('south');
    expect(nearest({ q: 13, r: 2 }, WIDE)).toBe('east');
    expect(nearest({ q: -10, r: 0 }, LONG)).toBe('west');
  });

  it('shoots where cliffs shut it off from the side', () => {
    const at = { q: -9, r: 4 };
    const grid = createHexGrid(WIDE);
    const fires = () =>
      !holdsFireToLeave(
        {
          events: [],
          currentState: {
            ...catalogBattle(TANK, 6, TANK).session.getSession().currentState,
            units: {
              attacker: {
                ...tank,
                position: at,
                isRetreating: true,
                retreatTargetEdge: 'west',
              },
            },
          },
          grid,
        },
        'attacker',
      );
    expect(fires()).toBe(false);
    for (const [key, hex] of grid.hexes)
      if (hexDistance(hex.coord, at) === 2)
        grid.hexes.set(key, { ...hex, elevation: 9 });
    expect(fires()).toBe(true);
  });
});
