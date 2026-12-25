/**
 * The simulator takes no skid roll for turns made straight after standing up
 * (MegaMek 48fcb2f64 Entity.java:9479, MoveStep.java:575,1002).
 */
import { describe, expect, it } from '@jest/globals';

import { commitValidatedMovement } from '@/simulation/runner/phases/movementCommit';
import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
  PSRTrigger,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { createHexGrid } from '../../hexGrid';
import { coordToKey, hexNeighbor } from '../../hexMath';

const ORIGIN = { q: 0, r: 0 };

/** Turn right on a paved hex, run one hex off it, and count the skid rolls. */
function skidRolls(startsAfterStanding: boolean): number {
  const to = hexNeighbor(ORIGIN, Facing.Northeast);
  const grid = createHexGrid({ radius: 4 });
  grid.hexes.set(coordToKey(ORIGIN), {
    ...grid.hexes.get(coordToKey(ORIGIN))!,
    terrain: TerrainType.Pavement,
  });
  const unit = {
    ...createMinimalUnitState('u1', GameSide.Player, ORIGIN),
    facing: Facing.North,
    secondaryFacing: Facing.North,
  };
  const currentState: IGameState = {
    gameId: 'standing-skid',
    turn: 1,
    phase: GamePhase.Movement,
    status: GameStatus.Active,
    units: { u1: unit },
    initiativeWinner: GameSide.Player,
    firstMover: GameSide.Player,
    activationIndex: 0,
    turnEvents: [],
  };
  const events: IGameEvent[] = [];
  commitValidatedMovement({
    currentState,
    events,
    gameId: 'standing-skid',
    grid,
    unitId: 'u1',
    unit,
    payload: {
      unitId: 'u1',
      from: ORIGIN,
      to,
      facing: Facing.Northeast,
      movementType: MovementType.Run,
      mpUsed: 2,
      heatGenerated: 2,
    },
    validationCapability: { walkMP: 4, runMP: 6, jumpMP: 0 },
    mpCost: 2,
    heatGenerated: 2,
    path: [ORIGIN, to],
    startsAfterStanding,
    d6Roller: () => 6,
  });
  return events.filter(
    (event) =>
      (event.payload as { reasonCode?: string }).reasonCode ===
        PSRTrigger.Skidding && event.type === GameEventType.PSRTriggered,
  ).length;
}

describe('a simulator move begun by standing up', () => {
  it('takes no skid roll for its first turn, which another move does', () => {
    expect(skidRolls(false)).toBe(1);
    expect(skidRolls(true)).toBe(0);
  });
});
