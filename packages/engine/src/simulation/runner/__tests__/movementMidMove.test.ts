/**
 * The simulator stops a unit where it fails a movement check, through the same
 * walk as a played battle.
 */
import { describe, expect, it } from '@jest/globals';

import { commitValidatedMovement } from '@/simulation/runner/phases/movementCommit';
import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';

const START = { q: 0, r: 0 };
const MIDDLE = { q: 0, r: -1 };
const END = { q: 0, r: -2 };

/** Walk two hexes north through water, with another unit at `bystander`. */
function walk(die: number, bystander = { q: 4, r: 0 }) {
  const grid = createHexGrid({ radius: 6 });
  const wet = grid.hexes.get(coordToKey(MIDDLE))!;
  grid.hexes.set(coordToKey(MIDDLE), {
    ...wet,
    terrain: JSON.stringify([{ type: TerrainType.Water, level: 1 }]),
  });
  const unit = (id: string, side: GameSide, at: typeof START) => ({
    ...createMinimalUnitState(id, side, at),
    facing: Facing.North,
    piloting: 5,
    tonnage: 50,
  });
  const state = {
    gameId: 'mid-move',
    turn: 1,
    phase: GamePhase.Movement,
    units: {
      mover: unit('mover', GameSide.Player, START),
      other: unit('other', GameSide.Opponent, bystander),
    },
  } as unknown as IGameState;
  const events: IGameEvent[] = [];
  const next = commitValidatedMovement({
    currentState: state,
    events,
    gameId: state.gameId,
    grid,
    unitId: 'mover',
    unit: state.units.mover,
    payload: {
      unitId: 'mover',
      from: START,
      to: END,
      facing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 3,
      heatGenerated: 1,
    },
    validationCapability: { walkMP: 6, runMP: 9, jumpMP: 0 },
    mpCost: 3,
    heatGenerated: 1,
    path: [START, MIDDLE, END],
    d6Roller: () => die,
  });
  return { next, types: events.map((event) => event.type) };
}

describe('a movement check the simulator rolls where it is met', () => {
  it('leaves the unit prone in the hex it fell in', () => {
    const { next, types } = walk(1);

    expect(types).toContain(GameEventType.MovementInterrupted);
    expect(types).toContain(GameEventType.UnitFell);
    expect(next.units.mover.position).toEqual(MIDDLE);
    expect(next.units.mover.prone).toBe(true);
    expect(next.units.mover.hexesMovedThisTurn).toBe(1);
    expect(next.units.mover.pendingPSRs ?? []).toEqual([]);
  });

  it('pushes on whoever stood where it fell', () => {
    const { next } = walk(1, MIDDLE);

    expect(next.units.mover.position).toEqual(MIDDLE);
    expect(next.units.other.position).toEqual(END);
  });

  it('walks on to the ordered hex when the check passes', () => {
    const { next, types } = walk(6);

    expect(types).not.toContain(GameEventType.MovementInterrupted);
    expect(next.units.mover.position).toEqual(END);
    expect(next.units.mover.prone).toBeFalsy();
  });
});
