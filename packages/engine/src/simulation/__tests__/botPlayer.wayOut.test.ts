/** A slow unit whose mission sends it off the map, on ground that costs it all it has. */
import {
  Facing,
  GameSide,
  type IHexCoordinate,
  type IMovementCapability,
  TerrainType,
} from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { BotPlayer } from '../ai/BotPlayer';
import { DEFAULT_BEHAVIOR } from '../ai/types';
import { SeededRandom } from '../core/SeededRandom';
import {
  createMinimalGrid,
  createMinimalUnitState,
  toAIUnitState,
} from '../runner/SimulationRunnerSupport';

const RADIUS = 5;
type Ground = readonly [
  q: number,
  r: number,
  elevation: number,
  terrain?: TerrainType,
];

/**
 * Lets the computer move one unit from (0, -2), facing south, between cliffs
 * and over the open ground alone. Returns where it is after 20 turns, or when
 * it has reached the south edge.
 */
function drive(
  open: readonly Ground[],
  capability: IMovementCapability,
): IHexCoordinate {
  const board = createMinimalGrid(RADIUS);
  const hexes = new Map(board.hexes);
  hexes.forEach((hex, key) => hexes.set(key, { ...hex, elevation: 20 }));
  for (const [q, r, elevation, terrain = TerrainType.Clear] of open) {
    const key = coordToKey({ q, r });
    hexes.set(key, { ...hexes.get(key)!, elevation, terrain });
  }
  const bot = new BotPlayer(new SeededRandom(3), DEFAULT_BEHAVIOR);
  let unit = {
    ...createMinimalUnitState('slow', GameSide.Player, { q: 0, r: -2 }),
    facing: Facing.South,
  };
  for (let turn = 0; turn < 20 && unit.position.r < RADIUS; turn++) {
    const order = bot.playMovementPhase(
      {
        ...toAIUnitState(unit, []),
        missionGoal: { edge: 'south', size: hexagonOf(RADIUS) },
      },
      { ...board, hexes },
      capability,
    );
    if (order && 'to' in order.payload)
      unit = {
        ...unit,
        position: order.payload.to,
        facing: order.payload.facing,
      };
  }
  return unit.position;
}

it('does not wait before a step it can never pay for', () => {
  // Straight ahead, woods one level up cost 4 of its 3 points.
  const end = drive(
    [
      [0, -2, 0],
      [0, -1, 0],
      [0, 0, 1, TerrainType.HeavyWoods],
      [0, 1, 0],
      [0, 2, 0],
      [0, 3, 0],
      [0, 4, 0],
      [0, 5, 0],
      // The way round costs more points in all, but each hex only 2.
      ...[
        [-1, 0],
        [-2, 1],
        [-2, 2],
        [-2, 3],
        [-2, 4],
        [-2, 5],
      ].map(([q, r]): Ground => [q!, r!, 0, TerrainType.LightWoods]),
    ],
    { walkMP: 2, runMP: 3, jumpMP: 0 },
  );
  expect(end).toEqual({ q: -2, r: 5 });
});

it('turns first when a turn and the next hex cost too much together', () => {
  // One level up takes a tank all 3 points, and the way starts sideways.
  const end = drive(
    [
      [0, -2, 0],
      [-1, -1, 1],
      [-1, 0, 2],
      [-1, 1, 3],
      [-1, 2, 4],
      [-1, 3, 5],
      [-1, 4, 6],
      [-1, 5, 7],
    ],
    { walkMP: 2, runMP: 3, jumpMP: 0, movementMode: 'tracked' },
  );
  expect(end).toEqual({ q: -1, r: 5 });
});
