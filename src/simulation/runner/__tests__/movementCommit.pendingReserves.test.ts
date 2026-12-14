/**
 * Focused tests for pending conversion & altitude-control MP reserves in
 * `SimulationRunner` movement planning and commitment (`movementCommit.ts`).
 *
 * Verifies:
 * 1. Conversion reserves (`pendingConversionStepCount`, `pendingConversionMpCost`)
 *    and altitude-control reserves (`pendingAltitudeControlStepCount`,
 *    `pendingAltitudeControlMpCost`) are charged through the shared commit
 *    context owner without double-charging.
 * 2. Exact-budget acceptance vs over-budget rejection across ground, lateral,
 *    jump, hull-down, combined reserves, zero-MP conversion, stationary, and
 *    ordinary (no-reserve) moves, in agreement with `validateCommittedMovement`.
 * 3. `MovementDeclared` stamps distinct conversion/altitude-control metadata
 *    only when present, decomposes lateral shifts against post-reserve MP, and
 *    clears consumed reserves from live runner state to match `applyEvent` replay.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - `megamek/src/megamek/common/units/QuadVee.java:412-429` (`conversionCost`)
 * - `megamek/src/megamek/common/moves/ConvertModeStep.java:61-67` (`CONVERT_MODE` MP)
 * - `megamek/src/megamek/common/moves/MovePath.java:275-277` (converting QuadVee cannot shift)
 * - `megamek/src/megamek/common/moves/UpStep.java:61-84` & `DownStep.java:61-80` (altitude control MP)
 * - `megamek/src/megamek/common/moves/MoveStep.java:899,1195-1197,2750-2753` (cumulative `mpUsed` vs allowance)
 */

import { describe, expect, it } from '@jest/globals';

import {
  AXIAL_DIRECTION_DELTAS,
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
  type IGameEvent,
  type IGameState,
  type IHexCoordinate,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IMovementInvalidPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { applyEvent } from '@/utils/gameplay/gameState';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';

import { planRunnerMovementLeg } from '../phases/movementCommit';
import { runMovementUnitTurn } from '../phases/movementUnitTurn';
import {
  createMinimalGrid,
  createMinimalUnitState,
} from '../SimulationRunnerSupport';
import {
  expectSingleMovementInvalid,
  ScriptedMovePlayer,
} from './movementPhase.behavior.test-helpers';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const N1: IHexCoordinate = {
  q: ORIGIN.q + AXIAL_DIRECTION_DELTAS[Facing.North].q,
  r: ORIGIN.r + AXIAL_DIRECTION_DELTAS[Facing.North].r,
};
const N2: IHexCoordinate = { q: N1.q * 2, r: N1.r * 2 };
const N3: IHexCoordinate = { q: N1.q * 3, r: N1.r * 3 };
const NE1: IHexCoordinate = {
  q: ORIGIN.q + AXIAL_DIRECTION_DELTAS[Facing.Northeast].q,
  r: ORIGIN.r + AXIAL_DIRECTION_DELTAS[Facing.Northeast].r,
};
const S1: IHexCoordinate = {
  q: ORIGIN.q + AXIAL_DIRECTION_DELTAS[Facing.South].q,
  r: ORIGIN.r + AXIAL_DIRECTION_DELTAS[Facing.South].r,
};

const QUADVEE_PROFILE = { kind: 'quadvee' as const, standingHeight: 1 };

function makeState(unitOverrides: Partial<IUnitGameState> = {}): {
  readonly state: IGameState;
  readonly unit: IUnitGameState;
} {
  const unit: IUnitGameState = {
    ...createMinimalUnitState('player-1', GameSide.Player, ORIGIN),
    facing: Facing.North,
    secondaryFacing: Facing.North,
    ...unitOverrides,
  };
  const state: IGameState = {
    gameId: 'runner-pending-reserves-test',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: { 'player-1': unit },
    turnEvents: [],
  };
  return { state, unit };
}

function runTurn(options: {
  readonly unitOverrides?: Partial<IUnitGameState>;
  readonly to: IHexCoordinate;
  readonly facing: Facing;
  readonly movementType: MovementType;
  readonly capability: IMovementCapability;
}): {
  readonly initialState: IGameState;
  readonly nextState: IGameState;
  readonly events: readonly IGameEvent[];
  readonly declared?: IMovementDeclaredPayload;
} {
  const grid = createMinimalGrid(5);
  const { state } = makeState(options.unitOverrides);
  const events: IGameEvent[] = [];
  const nextState = runMovementUnitTurn({
    currentState: state,
    unitId: 'player-1',
    botPlayer: new ScriptedMovePlayer(
      'player-1',
      options.to,
      options.movementType,
      options.facing,
    ),
    grid,
    events,
    gameId: state.gameId,
    movementCapabilitiesByUnit: new Map([['player-1', options.capability]]),
    d6Roller: () => 6,
  });
  const declared = events.find(
    (event) => event.type === GameEventType.MovementDeclared,
  )?.payload as IMovementDeclaredPayload | undefined;
  return { initialState: state, nextState, events, declared };
}

describe('SimulationRunner movementCommit pending conversion reserves', () => {
  it('rejects over-budget converting QuadVee front-right move at 5 MP > Walk 4 and matches validateCommittedMovement', () => {
    const grid = createMinimalGrid(5);
    const capability: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      unitHeightProfile: QUADVEE_PROFILE,
      mekLegProfile: 'quad',
    };
    const unitOverrides: Partial<IUnitGameState> = {
      unitType: 'QuadVee',
      isQuad: true,
      conversionMode: 'mek',
      abilities: ['maneuvering_ace'],
      pendingConversionStepCount: 1,
      pendingConversionMpCost: 2,
    };
    const { unit } = makeState(unitOverrides);

    const interactive = validateCommittedMovement({
      grid,
      unit,
      to: NE1,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability,
    });
    const planned = planRunnerMovementLeg({
      grid,
      unitId: unit.id,
      unit,
      payload: {
        unitId: unit.id,
        from: ORIGIN,
        to: NE1,
        facing: Facing.North,
        movementType: MovementType.Walk,
        mpUsed: 3,
        heatGenerated: 1,
      },
      validationCapability: capability,
      validationHeat: 0,
    });

    expect(interactive.valid).toBe(false);
    expect(interactive.mpCost).toBe(5);
    expect(planned.validation.valid).toBe(false);
    expect(planned.validation.mpCost).toBe(5);

    const turn = runTurn({
      unitOverrides,
      to: NE1,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability,
    });
    expect(turn.declared).toBeUndefined();
    expectSingleMovementInvalid(turn.events, 'InsufficientMP');
    expect((turn.events[0].payload as IMovementInvalidPayload).mpCost).toBe(5);
  });

  it('commits exact-budget converting QuadVee moves, stamps conversion metadata, and clears live & replayed reserves', () => {
    const quadVeeWalk5: IMovementCapability = {
      walkMP: 5,
      runMP: 8,
      jumpMP: 0,
      unitHeightProfile: QUADVEE_PROFILE,
      mekLegProfile: 'quad',
    };
    const convertingOverrides: Partial<IUnitGameState> = {
      unitType: 'QuadVee',
      isQuad: true,
      conversionMode: 'mek',
      abilities: ['maneuvering_ace'],
      pendingConversionStepCount: 1,
      pendingConversionMpCost: 2,
    };

    // Exact budget: 2 conversion + 3 turn-move-turn = 5 MP <= Walk 5 (lateral blocked while converting).
    const exactLateralAttempt = runTurn({
      unitOverrides: convertingOverrides,
      to: NE1,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: quadVeeWalk5,
    });
    expect(exactLateralAttempt.declared).toMatchObject({
      to: NE1,
      facing: Facing.North,
      mpUsed: 5,
      conversionStepCount: 1,
      conversionMpCost: 2,
    });
    expect(
      exactLateralAttempt.declared?.steps?.map((step) => step.kind),
    ).not.toContain('lateral');
    expect(
      'altitudeControlStepCount' in (exactLateralAttempt.declared ?? {}),
    ).toBe(false);
    expect(
      'altitudeControlMpCost' in (exactLateralAttempt.declared ?? {}),
    ).toBe(false);

    // Consumed pending conversion fields are cleared in both live state and replayed state.
    expect(exactLateralAttempt.nextState.units['player-1']).not.toHaveProperty(
      'pendingConversionStepCount',
    );
    expect(exactLateralAttempt.nextState.units['player-1']).not.toHaveProperty(
      'pendingConversionMpCost',
    );
    const replayed = exactLateralAttempt.events.reduce(
      applyEvent,
      exactLateralAttempt.initialState,
    );
    expect(replayed.units['player-1']).not.toHaveProperty(
      'pendingConversionStepCount',
    );
    expect(replayed.units['player-1']).not.toHaveProperty(
      'pendingConversionMpCost',
    );

    // Exact-budget straight move: Walk 4 with 2-MP conversion allows 2 hexes (4 MP), blocks 3 hexes (5 MP).
    const quadVeeWalk4: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      unitHeightProfile: QUADVEE_PROFILE,
    };
    const straight2 = runTurn({
      unitOverrides: convertingOverrides,
      to: N2,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: quadVeeWalk4,
    });
    expect(straight2.declared).toMatchObject({
      to: N2,
      mpUsed: 4,
      hexesMoved: 2,
      conversionStepCount: 1,
      conversionMpCost: 2,
    });

    const straight3 = runTurn({
      unitOverrides: convertingOverrides,
      to: N3,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: quadVeeWalk4,
    });
    expectSingleMovementInvalid(straight3.events, 'InsufficientMP');
    expect(
      (straight3.events[0].payload as IMovementInvalidPayload).mpCost,
    ).toBe(5);
  });

  it('preserves zero-MP conversion steps and normalizes missing stepCount when conversionMpCost > 0', () => {
    const cap: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };

    // LAM AirMek->Mek two 0-MP conversion steps do not inflate MP but record step metadata.
    const zeroMpConversion = runTurn({
      unitOverrides: {
        pendingConversionStepCount: 2,
        pendingConversionMpCost: 0,
      },
      to: N1,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: cap,
    });
    expect(zeroMpConversion.declared).toMatchObject({
      to: N1,
      mpUsed: 1,
      conversionStepCount: 2,
      conversionMpCost: 0,
    });
    expect(zeroMpConversion.nextState.units['player-1']).not.toHaveProperty(
      'pendingConversionStepCount',
    );

    // Fixture setting only pendingConversionMpCost: 2 normalizes stepCount to 1.
    const costOnlyConversion = runTurn({
      unitOverrides: {
        pendingConversionMpCost: 2,
      },
      to: N1,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: cap,
    });
    expect(costOnlyConversion.declared).toMatchObject({
      to: N1,
      mpUsed: 3,
      conversionStepCount: 1,
      conversionMpCost: 2,
    });
  });
});

describe('SimulationRunner movementCommit pending altitude-control reserves', () => {
  it('enforces exact-budget WiGE altitude-control reserves distinctly from conversion reserves', () => {
    const wigeWalk3: IMovementCapability = {
      walkMP: 3,
      runMP: 5,
      jumpMP: 0,
      movementMode: 'wige',
      movementHeatProfile: 'none',
    };
    const altitudeOverrides: Partial<IUnitGameState> = {
      pendingAltitudeControlStepCount: 1,
      pendingAltitudeControlMpCost: 1,
    };

    // Exact budget: 1 altitude + 2 forward = 3 MP <= Walk 3.
    const straight2 = runTurn({
      unitOverrides: altitudeOverrides,
      to: N2,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: wigeWalk3,
    });
    expect(straight2.declared).toMatchObject({
      to: N2,
      mpUsed: 3,
      hexesMoved: 2,
      altitudeControlStepCount: 1,
      altitudeControlMpCost: 1,
    });
    expect('conversionStepCount' in (straight2.declared ?? {})).toBe(false);
    expect('conversionMpCost' in (straight2.declared ?? {})).toBe(false);
    expect(straight2.nextState.units['player-1']).not.toHaveProperty(
      'pendingAltitudeControlStepCount',
    );
    expect(straight2.nextState.units['player-1']).not.toHaveProperty(
      'pendingAltitudeControlMpCost',
    );
    const replayed = straight2.events.reduce(
      applyEvent,
      straight2.initialState,
    );
    expect(replayed.units['player-1']).not.toHaveProperty(
      'pendingAltitudeControlStepCount',
    );
    expect(replayed.units['player-1']).not.toHaveProperty(
      'pendingAltitudeControlMpCost',
    );

    // Over budget: 1 altitude + 3 forward = 4 MP > Walk 3.
    const straight3 = runTurn({
      unitOverrides: altitudeOverrides,
      to: N3,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: wigeWalk3,
    });
    expectSingleMovementInvalid(straight3.events, 'InsufficientMP');
    expect(
      (straight3.events[0].payload as IMovementInvalidPayload).mpCost,
    ).toBe(4);
  });

  it('subtracts altitude-control reserve before lateral decomposition and charges it on Jump', () => {
    const bipedMaOverrides: Partial<IUnitGameState> = {
      abilities: ['maneuvering_ace'],
      pendingAltitudeControlStepCount: 1,
      pendingAltitudeControlMpCost: 1,
    };

    // Walk 3: 1 altitude + 2 lateral shift = 3 MP -> legal and decomposes as ['lateral'].
    const exactLateral = runTurn({
      unitOverrides: bipedMaOverrides,
      to: NE1,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: { walkMP: 3, runMP: 5, jumpMP: 3 },
    });
    expect(exactLateral.declared).toMatchObject({
      to: NE1,
      mpUsed: 3,
      altitudeControlStepCount: 1,
      altitudeControlMpCost: 1,
    });
    expect(exactLateral.declared?.steps?.map((step) => step.kind)).toEqual([
      'lateral',
    ]);

    // Walk 2: 1 altitude + 2 lateral shift = 3 MP > Walk 2 -> rejected.
    const overBudgetLateral = runTurn({
      unitOverrides: bipedMaOverrides,
      to: NE1,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: { walkMP: 2, runMP: 3, jumpMP: 0 },
    });
    expectSingleMovementInvalid(overBudgetLateral.events, 'InsufficientMP');
    expect(
      (overBudgetLateral.events[0].payload as IMovementInvalidPayload).mpCost,
    ).toBe(3);

    // Jump 3: 1 altitude + 2 jump = 3 MP accepted; 1 altitude + 3 jump = 4 MP rejected.
    const jumpExact = runTurn({
      unitOverrides: {
        pendingAltitudeControlStepCount: 1,
        pendingAltitudeControlMpCost: 1,
      },
      to: N2,
      facing: Facing.North,
      movementType: MovementType.Jump,
      capability: { walkMP: 4, runMP: 6, jumpMP: 3 },
    });
    expect(jumpExact.declared).toMatchObject({
      to: N2,
      movementType: MovementType.Jump,
      mpUsed: 3,
      altitudeControlStepCount: 1,
      altitudeControlMpCost: 1,
    });

    const jumpOver = runTurn({
      unitOverrides: {
        pendingAltitudeControlStepCount: 1,
        pendingAltitudeControlMpCost: 1,
      },
      to: N3,
      facing: Facing.North,
      movementType: MovementType.Jump,
      capability: { walkMP: 4, runMP: 6, jumpMP: 3 },
    });
    expectSingleMovementInvalid(jumpOver.events, 'InsufficientMP');
    expect((jumpOver.events[0].payload as IMovementInvalidPayload).mpCost).toBe(
      4,
    );
  });
});

describe('SimulationRunner movementCommit no double-charge, Stationary, and ordinary controls', () => {
  it('combines hull-down exit + altitude control and conversion + altitude control once each without double charging', () => {
    // Hull-down Mek (2 exit, free initial turn) + 1 altitude control + 1 entry S1 = 4 MP exact.
    const hullDownExact = runTurn({
      unitOverrides: {
        hullDown: true,
        prone: false,
        pendingAltitudeControlStepCount: 1,
        pendingAltitudeControlMpCost: 1,
      },
      to: S1,
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
    });
    expect(hullDownExact.declared).toMatchObject({
      to: S1,
      mpUsed: 4,
      turningMpCost: 0,
      hullDownExitAttempt: true,
      altitudeControlStepCount: 1,
      altitudeControlMpCost: 1,
    });

    const hullDownOver = runTurn({
      unitOverrides: {
        hullDown: true,
        prone: false,
        pendingAltitudeControlStepCount: 1,
        pendingAltitudeControlMpCost: 1,
      },
      to: S1,
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability: { walkMP: 3, runMP: 5, jumpMP: 0 },
    });
    expectSingleMovementInvalid(hullDownOver.events, 'InsufficientMP');
    expect(
      (hullDownOver.events[0].payload as IMovementInvalidPayload).mpCost,
    ).toBe(4);

    // Combined conversion (2) + altitude control (1) + 1 forward = 4 MP exact.
    const combinedExact = runTurn({
      unitOverrides: {
        pendingConversionStepCount: 1,
        pendingConversionMpCost: 2,
        pendingAltitudeControlStepCount: 1,
        pendingAltitudeControlMpCost: 1,
      },
      to: N1,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
    });
    expect(combinedExact.declared).toMatchObject({
      to: N1,
      mpUsed: 4,
      conversionStepCount: 1,
      conversionMpCost: 2,
      altitudeControlStepCount: 1,
      altitudeControlMpCost: 1,
    });
    expect(combinedExact.nextState.units['player-1']).not.toHaveProperty(
      'pendingConversionMpCost',
    );
    expect(combinedExact.nextState.units['player-1']).not.toHaveProperty(
      'pendingAltitudeControlMpCost',
    );

    const combinedOver = runTurn({
      unitOverrides: {
        pendingConversionStepCount: 1,
        pendingConversionMpCost: 2,
        pendingAltitudeControlStepCount: 1,
        pendingAltitudeControlMpCost: 1,
      },
      to: N2,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
    });
    expectSingleMovementInvalid(combinedOver.events, 'InsufficientMP');
    expect(
      (combinedOver.events[0].payload as IMovementInvalidPayload).mpCost,
    ).toBe(5);
  });

  it('allows Stationary with pending reserves at 0 MP and keeps ordinary moves free of reserve fields', () => {
    const stationary = runTurn({
      unitOverrides: {
        pendingConversionStepCount: 1,
        pendingConversionMpCost: 2,
      },
      to: ORIGIN,
      facing: Facing.North,
      movementType: MovementType.Stationary,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
    });
    expect(stationary.declared).toMatchObject({
      to: ORIGIN,
      movementType: MovementType.Stationary,
      mpUsed: 0,
      conversionStepCount: 1,
      conversionMpCost: 2,
    });
    expect(stationary.nextState.units['player-1']).not.toHaveProperty(
      'pendingConversionMpCost',
    );

    const ordinary = runTurn({
      to: N1,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
    });
    expect(ordinary.declared).toMatchObject({
      to: N1,
      mpUsed: 1,
    });
    expect('conversionStepCount' in (ordinary.declared ?? {})).toBe(false);
    expect('conversionMpCost' in (ordinary.declared ?? {})).toBe(false);
    expect('altitudeControlStepCount' in (ordinary.declared ?? {})).toBe(false);
    expect('altitudeControlMpCost' in (ordinary.declared ?? {})).toBe(false);
  });
});
