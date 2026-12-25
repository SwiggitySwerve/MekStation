/**
 * Focused reproduction and regression tests for F6:
 * - `decomposeMovementSteps` turn-rule pricing (`turnsAreFree`, intact tripod
 *   consecutive turns, `startsAfterStanding` free initial turns cleared on
 *   first hex entry)
 * - `commitValidatedMovement` preserving authoritative selected path, turn
 *   rules, free initial turn, motive mode, and cost context
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - Free turns (BattleArmor / ConvInfantry without field artillery) and
 *   `hasJustStood`: `megamek/src/megamek/common/moves/TurnStep.java:76-79`
 * - Intact TripodMek consecutive turns & leg integrity:
 *   `megamek/src/megamek/common/moves/TurnStep.java:90-96`,
 *   `megamek/src/megamek/common/units/Mek.java:1397-1404`
 * - `GET_UP` sets `hasJustStood`, preserved across turns, cleared on hex entry:
 *   `megamek/src/megamek/common/moves/GetUpStep.java:62-63`,
 *   `megamek/src/megamek/common/moves/MoveStep.java:1002`,
 *   `megamek/src/megamek/common/moves/MoveStep.java:575`
 * - Turn-aware shortest path cost comparison:
 *   `megamek/src/megamek/common/pathfinder/ShortestPathFinder.java:100-106`,
 *   `megamek/src/megamek/common/pathfinder/comparators/MovePathMPCostComparator.java:46-49`
 * - Motive-mode terrain legality:
 *   `megamek/src/megamek/common/units/Tank.java:855-888,919-934`,
 *   `megamek/src/megamek/common/moves/MoveStep.java:650-655,1745`
 */

import { describe, expect, it } from '@jest/globals';

import type { IGroundTurnRules } from '@/utils/gameplay/movement';

import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
  type IGameEvent,
  type IGameState,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type ITurnStep,
  type IUnitGameState,
} from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  calculateGroundPathTurningMpCost,
  assertMovementStepConservation,
  decomposeMovementSteps,
} from '@/utils/gameplay/movement/eventPath';

import { commitValidatedMovement } from '../phases/movementCommit';
import {
  createMinimalGrid,
  createMinimalUnitState,
} from '../SimulationRunnerSupport';
import { runScriptedMove } from './movementPhase.behavior.test-helpers';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const S1: IHexCoordinate = { q: 0, r: 1 };
const S2: IHexCoordinate = { q: 0, r: 2 };
const SE1: IHexCoordinate = { q: 1, r: 0 };
const S1_SE: IHexCoordinate = { q: 1, r: 1 };

const INTACT_TRIPOD_RULES: IGroundTurnRules = {
  turnsAreFree: false,
  onlyFirstOfConsecutiveTurnsCosts: true,
};

const DAMAGED_TRIPOD_RULES: IGroundTurnRules = {
  turnsAreFree: false,
  onlyFirstOfConsecutiveTurnsCosts: false,
};

const FREE_TURN_RULES: IGroundTurnRules = {
  turnsAreFree: true,
  onlyFirstOfConsecutiveTurnsCosts: false,
};

function twoCorridorGrid(): IHexGrid {
  const base = createMinimalGrid(4);
  const hexes = new Map(base.hexes);
  for (const [key, hex] of hexes.entries()) {
    hexes.set(key, { ...hex, terrain: '', elevation: 5 });
  }
  const open = (coord: IHexCoordinate, elevation: number): void => {
    const key = coordToKey(coord);
    const existing = hexes.get(key);
    if (!existing) throw new Error(`Missing hex ${key}`);
    hexes.set(key, { ...existing, terrain: '', elevation });
  };
  open(ORIGIN, 0);
  open(S2, 0);
  open(S1, 1);
  open(SE1, 0);
  open(S1_SE, 0);
  return { ...base, hexes };
}

function makeState(unitOverrides: Partial<IUnitGameState> = {}): {
  state: IGameState;
  unit: IUnitGameState;
} {
  const unit: IUnitGameState = {
    ...createMinimalUnitState('u1', GameSide.Player, ORIGIN),
    facing: Facing.North,
    secondaryFacing: Facing.North,
    ...unitOverrides,
  };
  const state: IGameState = {
    gameId: 'sim-f6',
    turn: 1,
    phase: GamePhase.Movement,
    status: GameStatus.Active,
    units: { u1: unit },
    initiativeWinner: GameSide.Player,
    firstMover: GameSide.Player,
    activationIndex: 0,
    turnEvents: [],
  };
  return { state, unit };
}

function turnStepsOf(
  steps: readonly { readonly kind: string; readonly mpCost?: number }[],
): readonly ITurnStep[] {
  return steps.filter((s): s is ITurnStep => s.kind === 'turn');
}

describe('F6: decomposeMovementSteps respects ground turn rules and startsAfterStanding', () => {
  it('prices BattleArmor free turns (turnsAreFree) at 0 MP per turn step and matches calculateGroundPathTurningMpCost', () => {
    const grid = createMinimalGrid(3);
    const path = [ORIGIN, S1];
    const baCap: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementTerrainProfile: 'infantry',
      movementHeatProfile: 'none',
      turnsAreFree: true,
    };

    const result = decomposeMovementSteps({
      from: ORIGIN,
      to: S1,
      fromFacing: Facing.North,
      toFacing: Facing.Southeast,
      movementType: MovementType.Walk,
      mpUsed: 1,
      path,
      grid,
      movementCapability: baCap,
      movementContext: {},
    });

    const expectedTurning = calculateGroundPathTurningMpCost({
      path,
      fromFacing: Facing.North,
      toFacing: Facing.Southeast,
      turnRules: FREE_TURN_RULES,
    });
    expect(expectedTurning).toBe(0);
    expect(result.turningMpCost).toBe(0);
    expect(result.hexesMoved).toBe(1);
    expect(result.straightHexes).toBe(1);
    const turns = turnStepsOf(result.steps);
    expect(turns.length).toBeGreaterThan(0);
    expect(turns.every((step) => step.mpCost === 0)).toBe(true);
    assertMovementStepConservation(result, 1);

    // Same-hex turn with free turns also charges 0 MP.
    const sameHex = decomposeMovementSteps({
      from: ORIGIN,
      to: ORIGIN,
      fromFacing: Facing.North,
      toFacing: Facing.South,
      movementType: MovementType.Walk,
      mpUsed: 0,
      movementCapability: baCap,
      turnRules: FREE_TURN_RULES,
      movementContext: {},
    });
    expect(sameHex.turningMpCost).toBe(0);
    expect(turnStepsOf(sameHex.steps).map((s) => s.mpCost)).toEqual([0, 0, 0]);
  });

  it('prices intact TripodMek consecutive turns as [1, 0, 0] and damaged-leg tripod as [1, 1, 1]', () => {
    const grid = createMinimalGrid(3);
    const path = [ORIGIN, S1, S2];

    const intact = decomposeMovementSteps({
      from: ORIGIN,
      to: S2,
      fromFacing: Facing.North,
      toFacing: Facing.South,
      movementType: MovementType.Walk,
      mpUsed: 3,
      path,
      grid,
      turnRules: INTACT_TRIPOD_RULES,
      movementContext: {},
    });

    expect(intact.turningMpCost).toBe(
      calculateGroundPathTurningMpCost({
        path,
        fromFacing: Facing.North,
        toFacing: Facing.South,
        turnRules: INTACT_TRIPOD_RULES,
      }),
    );
    expect(intact.turningMpCost).toBe(1);
    expect(turnStepsOf(intact.steps).map((s) => s.mpCost)).toEqual([1, 0, 0]);
    assertMovementStepConservation(intact, 3);

    // Same-hex 180-degree turn for intact tripod costs 1 MP ([1, 0, 0]).
    const sameHex = decomposeMovementSteps({
      from: ORIGIN,
      to: ORIGIN,
      fromFacing: Facing.North,
      toFacing: Facing.South,
      movementType: MovementType.Walk,
      mpUsed: 1,
      turnRules: INTACT_TRIPOD_RULES,
      movementContext: {},
    });
    expect(sameHex.turningMpCost).toBe(1);
    expect(turnStepsOf(sameHex.steps).map((s) => s.mpCost)).toEqual([1, 0, 0]);

    // Damaged-leg tripod pays every hexside ([1, 1, 1] = 3 MP).
    const damaged = decomposeMovementSteps({
      from: ORIGIN,
      to: S1,
      fromFacing: Facing.North,
      toFacing: Facing.South,
      movementType: MovementType.Walk,
      mpUsed: 4,
      path: [ORIGIN, S1],
      grid,
      turnRules: DAMAGED_TRIPOD_RULES,
      movementContext: {},
    });
    expect(damaged.turningMpCost).toBe(3);
    expect(turnStepsOf(damaged.steps).map((s) => s.mpCost)).toEqual([1, 1, 1]);
  });

  it('prices startsAfterStanding initial turns free before first hex and charges final turns after moving', () => {
    const grid = createMinimalGrid(3);
    const path = [ORIGIN, S1, S2];

    const result = decomposeMovementSteps({
      from: ORIGIN,
      to: S2,
      fromFacing: Facing.North,
      toFacing: Facing.Southeast,
      movementType: MovementType.Walk,
      mpUsed: 3,
      path,
      grid,
      startsAfterStanding: true,
      movementContext: {},
    });

    // 3 initial turns (N->NE->SE->S) are free (0,0,0); final turn (S->SE) after
    // entering hexes costs 1 MP (MoveStep.java:575 clears hasJustStood).
    expect(result.turningMpCost).toBe(
      calculateGroundPathTurningMpCost({
        path,
        fromFacing: Facing.North,
        toFacing: Facing.Southeast,
        startsAfterStanding: true,
      }),
    );
    expect(result.turningMpCost).toBe(1);
    expect(turnStepsOf(result.steps).map((s) => s.mpCost)).toEqual([
      0, 0, 0, 1,
    ]);
    assertMovementStepConservation(result, 3);

    // Same-hex turn with startsAfterStanding: all turns free.
    const sameHex = decomposeMovementSteps({
      from: ORIGIN,
      to: ORIGIN,
      fromFacing: Facing.North,
      toFacing: Facing.South,
      movementType: MovementType.Walk,
      mpUsed: 0,
      startsAfterStanding: true,
      movementContext: {},
    });
    expect(sameHex.turningMpCost).toBe(0);
    expect(turnStepsOf(sameHex.steps).map((s) => s.mpCost)).toEqual([0, 0, 0]);
  });
});

describe('F6: commitValidatedMovement preserves authoritative path, turn rules, free initial turn, and motive mode', () => {
  it('records BattleArmor MovementDeclared with turningMpCost=0 and 0-MP turn steps via runMovementUnitTurn', () => {
    const grid = createMinimalGrid(4);
    const baCap: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementTerrainProfile: 'infantry',
      movementHeatProfile: 'none',
      turnsAreFree: true,
    };

    const { events } = runScriptedMove(
      grid,
      S1,
      { facing: Facing.North, secondaryFacing: Facing.North },
      {
        movementType: MovementType.Walk,
        facing: Facing.Southeast,
        capability: baCap,
      },
    );

    const declared = events.find(
      (e) => e.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(declared).toBeDefined();
    expect(declared.mpUsed).toBe(1);
    expect(declared.turningMpCost).toBe(0);
    expect(declared.hexesMoved).toBe(1);
    expect(turnStepsOf(declared.steps ?? []).every((s) => s.mpCost === 0)).toBe(
      true,
    );
  });

  it('records intact TripodMek turn-aware Route S [(0,0),(0,1),(0,2)] and turningMpCost=1 on twoCorridorGrid', () => {
    const walk5: IMovementCapability = { walkMP: 5, runMP: 8, jumpMP: 0 };

    const { events } = runScriptedMove(
      twoCorridorGrid(),
      S2,
      { facing: Facing.North, secondaryFacing: Facing.North, isTripod: true },
      {
        movementType: MovementType.Walk,
        facing: Facing.South,
        capability: walk5,
      },
    );

    const declared = events.find(
      (e) => e.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(declared).toBeDefined();
    expect(declared.mpUsed).toBe(5);
    expect(declared.path).toEqual([ORIGIN, S1, S2]);
    expect(declared.hexesMoved).toBe(2);
    expect(declared.straightHexes).toBe(2);
    expect(declared.turningMpCost).toBe(1);
    expect(turnStepsOf(declared.steps ?? []).map((s) => s.mpCost)).toEqual([
      1, 0, 0,
    ]);
  });

  it('records hull-down Mek exit with free initial turns (turningMpCost=0, turn steps [0,0])', () => {
    const grid = createMinimalGrid(4);
    const walk3: IMovementCapability = { walkMP: 3, runMP: 5, jumpMP: 0 };

    const { events } = runScriptedMove(
      grid,
      SE1,
      { facing: Facing.North, secondaryFacing: Facing.North, hullDown: true },
      {
        movementType: MovementType.Walk,
        facing: Facing.Southeast,
        capability: walk3,
      },
    );

    const declared = events.find(
      (e) => e.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(declared).toBeDefined();
    expect(declared.mpUsed).toBe(3);
    expect(declared.turningMpCost).toBe(0);
    expect(turnStepsOf(declared.steps ?? []).map((s) => s.mpCost)).toEqual([
      0, 0,
    ]);
  });

  it('preserves an explicitly supplied authoritative path in commitValidatedMovement without re-running entry-only pathfinding', () => {
    const grid = twoCorridorGrid();
    const { state, unit } = makeState({ isTripod: true });
    const events: IGameEvent[] = [];
    const authoritativePath: readonly IHexCoordinate[] = [ORIGIN, S1, S2];

    commitValidatedMovement({
      currentState: state,
      events,
      gameId: 'sim-f6',
      grid,
      unitId: 'u1',
      unit,
      payload: {
        unitId: 'u1',
        from: ORIGIN,
        to: S2,
        facing: Facing.South,
        movementType: MovementType.Walk,
        mpUsed: 5,
        heatGenerated: 1,
      },
      validationCapability: { walkMP: 5, runMP: 8, jumpMP: 0 },
      mpCost: 5,
      heatGenerated: 1,
      path: authoritativePath,
      turnRules: INTACT_TRIPOD_RULES,
      d6Roller: () => 6,
    });

    const declared = events.find(
      (e) => e.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(declared.path).toEqual(authoritativePath);
    expect(declared.turningMpCost).toBe(1);
    expect(turnStepsOf(declared.steps ?? []).map((s) => s.mpCost)).toEqual([
      1, 0, 0,
    ]);
  });

  it('records motive-mode legal path for wheeled vehicles avoiding water in commitValidatedMovement', () => {
    const base = createMinimalGrid(3);
    const hexes = new Map(base.hexes);
    // Block direct South step S1 with depth-1 water (legal for BattleMech walk,
    // prohibited for non-amphibious wheeled vehicles per Tank.java:868).
    const s1Hex = hexes.get(coordToKey(S1))!;
    hexes.set(coordToKey(S1), {
      ...s1Hex,
      terrain: JSON.stringify([{ type: 'water', level: 1 }]),
      elevation: 0,
    });
    const grid: IHexGrid = { ...base, hexes };

    const { state, unit } = makeState({ facing: Facing.Southeast });
    const events: IGameEvent[] = [];
    const wheeledCap: IMovementCapability = {
      walkMP: 6,
      runMP: 9,
      jumpMP: 0,
      movementMode: 'wheeled',
      movementHeatProfile: 'none',
    };

    commitValidatedMovement({
      currentState: state,
      events,
      gameId: 'sim-f6',
      grid,
      unitId: 'u1',
      unit,
      payload: {
        unitId: 'u1',
        from: ORIGIN,
        to: S2,
        facing: Facing.South,
        movementType: MovementType.Walk,
        mpUsed: 6,
        heatGenerated: 0,
      },
      validationCapability: wheeledCap,
      mpCost: 6,
      heatGenerated: 0,
      d6Roller: () => 6,
    });

    const declared = events.find(
      (e) => e.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(declared.path).toBeDefined();
    // Wheeled path MUST NOT pass through S1 (water).
    expect(
      declared.path?.some((coord) => coord.q === S1.q && coord.r === S1.r),
    ).toBe(false);
  });
});
