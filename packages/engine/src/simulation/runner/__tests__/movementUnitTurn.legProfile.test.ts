/**
 * Focused tests for movement leg-profile delegation in `runMovementUnitTurn`
 * (`movementUnitTurn.ts`), verifying:
 * 1. `validationCapability` passed to `planRunnerMovementLeg` and
 *    `commitValidatedMovement` and `standUpCapability` passed to
 *    `canAttemptRunnerStandUp` delegate through the sole owner
 *    `resolveMovementCapabilityWithUnitLegProfile` (never stamping
 *    `mekLegProfile: 'quad'` on vehicle-mode or converting QuadVees).
 * 2. End-to-end runner behavior preservation for ordinary modes, Maneuvering
 *    Ace, Quad, QuadVee Mek/vehicle/converting, Tripod, and prone stand-up.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` references
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - `megamek/src/megamek/common/moves/MovePath.java:271-292` (`canShift`)
 * - `megamek/src/megamek/common/moves/SideStepStep.java:47-58` (`postCompilation`)
 * - `megamek/src/megamek/common/units/QuadVee.java:58-63` (`CONV_MODE_MEK`, `CONV_MODE_VEHICLE`)
 * - `megamek/src/megamek/common/units/Mek.java:1384-1404` (`countBadLegs`, `atLeastOneBadLeg`)
 */

import { afterEach, describe, expect, it } from '@jest/globals';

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
import { UnitType } from '@/types/unit';

import * as movementCommit from '../phases/movementCommit';
import * as movementStandUp from '../phases/movementStandUp';

jest.mock('../phases/movementCommit', () => {
  const actual = jest.requireActual<typeof import('../phases/movementCommit')>(
    '../phases/movementCommit',
  );
  return {
    ...actual,
    planRunnerMovementLeg: jest.fn(
      (...args: Parameters<typeof actual.planRunnerMovementLeg>) =>
        actual.planRunnerMovementLeg(...args),
    ),
    commitValidatedMovement: jest.fn(
      (...args: Parameters<typeof actual.commitValidatedMovement>) =>
        actual.commitValidatedMovement(...args),
    ),
  };
});

jest.mock('../phases/movementStandUp', () => {
  const actual = jest.requireActual<typeof import('../phases/movementStandUp')>(
    '../phases/movementStandUp',
  );
  return {
    ...actual,
    canAttemptRunnerStandUp: jest.fn(
      (...args: Parameters<typeof actual.canAttemptRunnerStandUp>) =>
        actual.canAttemptRunnerStandUp(...args),
    ),
  };
});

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
const LATERAL_RIGHT: IHexCoordinate = {
  q: ORIGIN.q + AXIAL_DIRECTION_DELTAS[Facing.Northeast].q,
  r: ORIGIN.r + AXIAL_DIRECTION_DELTAS[Facing.Northeast].r,
};

const QUADVEE_PROFILE = { kind: 'quadvee' as const, standingHeight: 1 };

function makeState(unitOverrides: Partial<IUnitGameState> = {}): IGameState {
  const unit: IUnitGameState = {
    ...createMinimalUnitState('player-1', GameSide.Player, ORIGIN),
    facing: Facing.North,
    secondaryFacing: Facing.North,
    ...unitOverrides,
  };
  return {
    gameId: 'runner-leg-profile-test',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: { 'player-1': unit },
    turnEvents: [],
  };
}

function runTurn(options: {
  readonly unitOverrides?: Partial<IUnitGameState>;
  readonly to: IHexCoordinate;
  readonly facing: Facing;
  readonly movementType: MovementType;
  readonly capability: IMovementCapability;
  readonly d6Roller?: () => number;
}) {
  const grid = createMinimalGrid(4);
  const currentState = makeState(options.unitOverrides);
  const events: IGameEvent[] = [];
  const nextState = runMovementUnitTurn({
    currentState,
    unitId: 'player-1',
    botPlayer: new ScriptedMovePlayer(
      'player-1',
      options.to,
      options.movementType,
      options.facing,
    ),
    grid,
    events,
    gameId: currentState.gameId,
    movementCapabilitiesByUnit: new Map([['player-1', options.capability]]),
    d6Roller: options.d6Roller ?? (() => 6),
  });
  return { events, nextState };
}

afterEach(() => {
  jest.mocked(movementCommit.planRunnerMovementLeg).mockClear();
  jest.mocked(movementCommit.commitValidatedMovement).mockClear();
  jest.mocked(movementStandUp.canAttemptRunnerStandUp).mockClear();
});

describe('runMovementUnitTurn leg-profile handoff to shared lateralShift owner', () => {
  it('omits and strips mekLegProfile="quad" on validationCapability for QuadVee vehicle mode and converting states', () => {
    const planSpy = jest.mocked(movementCommit.planRunnerMovementLeg);
    const commitSpy = jest.mocked(movementCommit.commitValidatedMovement);

    const vehicleCap: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 4,
      unitHeightProfile: QUADVEE_PROFILE,
      mekLegProfile: 'quad',
    };
    const vehicleStraight = runTurn({
      unitOverrides: {
        unitType: 'QuadVee',
        isQuad: true,
        conversionMode: 'vehicle',
      },
      to: N1,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: vehicleCap,
    });
    expect(planSpy).toHaveBeenCalledTimes(1);
    const vehiclePlannedCap = planSpy.mock.calls[0][0].validationCapability;
    expect(vehiclePlannedCap.mekLegProfile).toBeUndefined();
    expect(vehiclePlannedCap.movementMode).toBe('tracked');
    expect(vehiclePlannedCap.jumpMP).toBe(0);
    expect(vehiclePlannedCap.unitHeight).toBe(0);
    expect(commitSpy).toHaveBeenCalledTimes(1);
    expect(
      commitSpy.mock.calls[0][0].validationCapability.mekLegProfile,
    ).toBeUndefined();
    expect(
      vehicleStraight.events.find(
        (e) => e.type === GameEventType.MovementDeclared,
      )?.payload as IMovementDeclaredPayload,
    ).toMatchObject({ to: N1, mpUsed: 1 });

    planSpy.mockClear();
    commitSpy.mockClear();

    // QuadVee actively converting: validationCapability must not carry mekLegProfile='quad', and lateral shift is rejected.
    const convertingCap: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 0,
      unitHeightProfile: QUADVEE_PROFILE,
      mekLegProfile: 'quad',
    };
    const convertingLateral = runTurn({
      unitOverrides: {
        unitType: 'QuadVee',
        isQuad: true,
        conversionMode: 'mek',
        abilities: ['maneuvering_ace'],
        pendingConversionStepCount: 1,
        pendingConversionMpCost: 2,
      },
      to: LATERAL_RIGHT,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: convertingCap,
    });
    expect(planSpy).toHaveBeenCalledTimes(1);
    expect(
      planSpy.mock.calls[0][0].validationCapability.mekLegProfile,
    ).toBeUndefined();
    expect(commitSpy).not.toHaveBeenCalled();
    expectSingleMovementInvalid(convertingLateral.events, 'InsufficientMP');
  });

  it('omits and strips mekLegProfile="quad" on standUpCapability for prone QuadVee vehicle/converting units while preserving ordinary prone Quad stand-up', () => {
    const standUpSpy = jest.mocked(movementStandUp.canAttemptRunnerStandUp);

    const vehicleStand = runTurn({
      unitOverrides: {
        prone: true,
        unitType: 'QuadVee',
        isQuad: true,
        conversionMode: 'vehicle',
      },
      to: N1,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: {
        walkMP: 4,
        runMP: 6,
        jumpMP: 0,
        unitHeightProfile: QUADVEE_PROFILE,
        mekLegProfile: 'quad',
      },
    });
    expect(standUpSpy).toHaveBeenCalledTimes(1);
    expect(
      standUpSpy.mock.calls[0][0].capability.mekLegProfile,
    ).toBeUndefined();
    expect(standUpSpy.mock.calls[0][0].capability.movementMode).toBe('tracked');
    expect(vehicleStand.events).toHaveLength(0);

    standUpSpy.mockClear();

    const quadStand = runTurn({
      unitOverrides: {
        prone: true,
        isQuad: true,
      },
      to: N1,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
    });
    expect(standUpSpy).toHaveBeenCalledTimes(1);
    expect(standUpSpy.mock.calls[0][0].capability.mekLegProfile).toBe('quad');
    expect(
      quadStand.events.some((e) => e.type === GameEventType.UnitStood),
    ).toBe(true);
  });

  it('preserves ordinary modes, MA, Quad, QuadVee Mek/vehicle, and Tripod runner movement outcomes', () => {
    const planSpy = jest.mocked(movementCommit.planRunnerMovementLeg);
    const cap2: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };
    const cap1: IMovementCapability = { walkMP: 1, runMP: 2, jumpMP: 0 };

    // 1. Ordinary Biped + MA lateral shift (+1 -> 2 MP)
    const bipedMa = runTurn({
      unitOverrides: { abilities: ['maneuvering_ace'] },
      to: LATERAL_RIGHT,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: cap2,
    });
    expect(
      planSpy.mock.calls[0][0].validationCapability.mekLegProfile,
    ).toBeUndefined();
    expect(
      bipedMa.events.find((e) => e.type === GameEventType.MovementDeclared)
        ?.payload as IMovementDeclaredPayload,
    ).toMatchObject({ to: LATERAL_RIGHT, mpUsed: 2 });

    // 2. Non-Mek Tracked + MA lateral shift rejected at 3 MP > Walk 2
    const tankMa = runTurn({
      unitOverrides: {
        unitType: UnitType.VEHICLE,
        abilities: ['maneuvering_ace'],
      },
      to: LATERAL_RIGHT,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: {
        ...cap2,
        movementMode: 'tracked',
        movementHeatProfile: 'none',
      },
    });
    expectSingleMovementInvalid(tankMa.events, 'InsufficientMP');
    expect((tankMa.events[0].payload as IMovementInvalidPayload).mpCost).toBe(
      3,
    );

    // 3. Ordinary Quad (+1 -> 2 MP) and MA Quad (+0 -> 1 MP), stamping mekLegProfile='quad'
    planSpy.mockClear();
    const quadOrdinary = runTurn({
      unitOverrides: { isQuad: true },
      to: LATERAL_RIGHT,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: cap2,
    });
    expect(planSpy.mock.calls[0][0].validationCapability.mekLegProfile).toBe(
      'quad',
    );
    expect(
      quadOrdinary.events.find((e) => e.type === GameEventType.MovementDeclared)
        ?.payload as IMovementDeclaredPayload,
    ).toMatchObject({ to: LATERAL_RIGHT, mpUsed: 2 });

    const quadMa = runTurn({
      unitOverrides: { isQuad: true, abilities: ['maneuvering_ace'] },
      to: LATERAL_RIGHT,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: cap1,
    });
    expect(
      quadMa.events.find((e) => e.type === GameEventType.MovementDeclared)
        ?.payload as IMovementDeclaredPayload,
    ).toMatchObject({ to: LATERAL_RIGHT, mpUsed: 1 });

    // 4. QuadVee Mek mode ordinary (+1 -> 2 MP) stamps mekLegProfile='quad'; vehicle mode + MA rejects lateral
    planSpy.mockClear();
    const qvMek = runTurn({
      unitOverrides: {
        unitType: 'QuadVee',
        isQuad: true,
        conversionMode: 'mek',
      },
      to: LATERAL_RIGHT,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: { ...cap2, unitHeightProfile: QUADVEE_PROFILE },
    });
    expect(planSpy.mock.calls[0][0].validationCapability.mekLegProfile).toBe(
      'quad',
    );
    expect(
      qvMek.events.find((e) => e.type === GameEventType.MovementDeclared)
        ?.payload as IMovementDeclaredPayload,
    ).toMatchObject({ to: LATERAL_RIGHT, mpUsed: 2 });

    const qvVehicleLateral = runTurn({
      unitOverrides: {
        unitType: 'QuadVee',
        isQuad: true,
        conversionMode: 'vehicle',
        abilities: ['maneuvering_ace'],
      },
      to: LATERAL_RIGHT,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: {
        ...cap2,
        unitHeightProfile: QUADVEE_PROFILE,
        mekLegProfile: 'quad',
      },
    });
    expectSingleMovementInvalid(qvVehicleLateral.events, 'InsufficientMP');
    expect(
      (qvVehicleLateral.events[0].payload as IMovementInvalidPayload).mpCost,
    ).toBe(3);

    // 5. Tripod intact (+1 even with MA) vs damaged-leg Tripod + MA (rejected)
    const intactTripod = runTurn({
      unitOverrides: { isTripod: true, abilities: ['maneuvering_ace'] },
      to: LATERAL_RIGHT,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: cap2,
    });
    expect(
      intactTripod.events.find((e) => e.type === GameEventType.MovementDeclared)
        ?.payload as IMovementDeclaredPayload,
    ).toMatchObject({ to: LATERAL_RIGHT, mpUsed: 2 });

    const intactTripodCap1 = runTurn({
      unitOverrides: { isTripod: true, abilities: ['maneuvering_ace'] },
      to: LATERAL_RIGHT,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: cap1,
    });
    expectSingleMovementInvalid(intactTripodCap1.events, 'InsufficientMP');
    expect(
      (intactTripodCap1.events[0].payload as IMovementInvalidPayload).mpCost,
    ).toBe(2);

    const damagedTripod = runTurn({
      unitOverrides: {
        isTripod: true,
        abilities: ['maneuvering_ace'],
        destroyedLocations: ['center_leg'],
      },
      to: LATERAL_RIGHT,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: cap2,
    });
    expectSingleMovementInvalid(damagedTripod.events, 'InsufficientMP');
    expect(
      (damagedTripod.events[0].payload as IMovementInvalidPayload).mpCost,
    ).toBe(3);

    // 6. Ordinary Evade mode uses unboosted capability (active MASC does not apply to Evade)
    const evadeTurn = runTurn({
      unitOverrides: { hasMASC: true, activeMASC: true },
      to: N1,
      facing: Facing.North,
      movementType: MovementType.Evade,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
    });
    expect(
      evadeTurn.events.find((e) => e.type === GameEventType.MovementDeclared)
        ?.payload as IMovementDeclaredPayload,
    ).toMatchObject({ to: N1, movementType: MovementType.Evade, mpUsed: 1 });
  });
});
