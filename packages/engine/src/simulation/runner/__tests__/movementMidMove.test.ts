/**
 * The simulator stops a unit where it fails a movement check, through the same
 * walk as a played battle.
 */
import { describe, expect, it } from '@jest/globals';

import { commitValidatedMovement } from '@/simulation/runner/phases/movementCommit';
import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';
import {
  TerrainType,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey, hexNeighbor } from '@/utils/gameplay/hexMath';
import { backwardCapability } from '@/utils/gameplay/movement/backwardMove';
import { WALK_BACKWARDS_LEVELS } from '@/utils/gameplay/movement/movementRuleIds';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';

const START = { q: 0, r: 0 };
const MIDDLE = { q: 0, r: -1 };
const END = { q: 0, r: -2 };

const WATER = { type: TerrainType.Water, level: 1 };

/** Walk two hexes north through `feature`, another unit at `bystander`. */
function walk(
  die: number,
  bystander = { q: 4, r: 0 },
  feature: ITerrainFeature = WATER,
) {
  const grid = createHexGrid({ radius: 6 });
  const wet = grid.hexes.get(coordToKey(MIDDLE))!;
  grid.hexes.set(coordToKey(MIDDLE), {
    ...wet,
    terrain: JSON.stringify([feature]),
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

describe('a wall the simulator breaks through', () => {
  const house = {
    type: TerrainType.Building,
    level: 2,
    constructionFactor: 40,
  };

  it('hurts the unit that fails its roll and the building, and stops nobody', () => {
    const { next, types } = walk(1, undefined, house);

    expect(types).toContain(GameEventType.DamageApplied);
    expect(types).toContain(GameEventType.TerrainChanged);
    expect(types).not.toContain(GameEventType.MovementInterrupted);
    expect(next.units.mover.position).toEqual(END);
    expect(next.units.mover.pendingPSRs ?? []).toEqual([]);
  });

  it('hurts only the building when the roll is made', () => {
    const { types } = walk(6, undefined, house);

    expect(types).not.toContain(GameEventType.DamageApplied);
    expect(types).toContain(GameEventType.TerrainChanged);
  });
});

/** A tank runs four paved hexes north, turns and runs one more. */
function drive(die: number) {
  const grid = createHexGrid({ radius: 8 });
  for (const [key, hex] of grid.hexes) {
    grid.hexes.set(key, { ...hex, terrain: TerrainType.Pavement });
  }
  const points = Object.fromEntries(
    [
      VehicleLocation.FRONT,
      VehicleLocation.LEFT,
      VehicleLocation.RIGHT,
      VehicleLocation.REAR,
    ].map((location) => [location, 30]),
  );
  const path = [2, 1, 0, -1, -2].map((r) => ({ q: 0, r }));
  const end = hexNeighbor({ q: 0, r: -2 }, Facing.Northeast);
  const tank = {
    ...createMinimalUnitState('tank', GameSide.Player, path[0]!),
    facing: Facing.North,
    piloting: 5,
    tonnage: 40,
    unitType: UnitType.VEHICLE,
    combatState: {
      kind: 'vehicle',
      state: createVehicleCombatState({
        unitId: 'tank',
        motionType: GroundMotionType.TRACKED,
        originalCruiseMP: 8,
        armor: points,
        structure: points,
      }),
    },
  };
  const state = {
    gameId: 'skid',
    turn: 1,
    phase: GamePhase.Movement,
    units: { tank },
  } as unknown as IGameState;
  const events: IGameEvent[] = [];
  const next = commitValidatedMovement({
    currentState: state,
    events,
    gameId: state.gameId,
    grid,
    unitId: 'tank',
    unit: state.units.tank!,
    payload: {
      unitId: 'tank',
      from: path[0]!,
      to: end,
      facing: Facing.Northeast,
      movementType: MovementType.Run,
      mpUsed: 6,
      heatGenerated: 0,
    },
    validationCapability: {
      walkMP: 8,
      runMP: 12,
      jumpMP: 0,
      movementMode: 'tracked',
    },
    mpCost: 6,
    heatGenerated: 0,
    path: [...path, end],
    d6Roller: () => die,
  });
  return { tank: next.units.tank!, end };
}

describe('a vehicle in the simulator', () => {
  it('skids straight on when its driving roll fails', () => {
    const { tank } = drive(1);

    expect(tank.position).toEqual({ q: 0, r: -4 });
    expect(tank.skiddedThisTurn).toBe(true);
  });

  it('turns as ordered when it passes', () => {
    const { tank, end } = drive(6);

    expect(tank.position).toEqual(end);
  });
});

/** A tank facing north backs one hex south, up a level. */
function backUp(die: number) {
  const grid = createHexGrid({ radius: 4 });
  const behind = { q: 0, r: 1 };
  grid.hexes.set(coordToKey(behind), {
    ...grid.hexes.get(coordToKey(behind))!,
    elevation: 1,
  });
  const tank = {
    ...createMinimalUnitState('tank', GameSide.Player, START),
    facing: Facing.North,
    piloting: 5,
    tonnage: 40,
    unitType: UnitType.VEHICLE,
    combatState: {
      kind: 'vehicle',
      state: createVehicleCombatState({
        unitId: 'tank',
        motionType: GroundMotionType.TRACKED,
        originalCruiseMP: 4,
        armor: {},
        structure: {},
      }),
    },
  };
  const state = {
    gameId: 'back-up',
    turn: 1,
    phase: GamePhase.Movement,
    units: { tank },
  } as unknown as IGameState;
  const events: IGameEvent[] = [];
  const next = commitValidatedMovement({
    currentState: state,
    events,
    gameId: state.gameId,
    grid,
    unitId: 'tank',
    unit: state.units.tank!,
    payload: {
      unitId: 'tank',
      from: START,
      to: behind,
      facing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 3,
      heatGenerated: 0,
      backward: true,
    },
    validationCapability: backwardCapability(
      { walkMP: 4, runMP: 6, jumpMP: 0, movementMode: 'tracked' },
      [WALK_BACKWARDS_LEVELS],
    ),
    optionalRules: [WALK_BACKWARDS_LEVELS],
    mpCost: 3,
    heatGenerated: 0,
    path: [START, behind],
    d6Roller: () => die,
  });
  return { tank: next.units.tank!, behind, events };
}

describe('a vehicle backing up a level in the simulator', () => {
  it('stays where it was when its driving roll fails', () => {
    const { tank, events } = backUp(1);

    expect(tank.position).toEqual(START);
    expect(tank.prone).toBeFalsy();
    expect(events.map((event) => event.type)).toContain(
      GameEventType.MovementInterrupted,
    );
  });

  it('gets up there when it passes', () => {
    const { tank, behind } = backUp(6);

    expect(tank.position).toEqual(behind);
  });
});
