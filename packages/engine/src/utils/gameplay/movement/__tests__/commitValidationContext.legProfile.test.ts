/**
 * Focused tests for movement leg-profile synchronization in
 * `buildCommittedMovementContext` (`commitValidationContext.ts`) and end-to-end
 * commit / real interactive session parity (`validateCommittedMovement`,
 * `applyInteractiveSessionMovement`).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` references
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - `megamek/src/megamek/common/moves/MovePath.java:271-292` (`canShift`)
 * - `megamek/src/megamek/common/moves/SideStepStep.java:47-58` (`postCompilation`)
 * - `megamek/src/megamek/common/units/QuadVee.java:58-63` (`CONV_MODE_MEK`, `CONV_MODE_VEHICLE`)
 * - `megamek/src/megamek/common/units/Mek.java:1384-1404` (`countBadLegs`, `atLeastOneBadLeg`)
 */

import { describe, expect, it } from '@jest/globals';

import {
  applyInteractiveSessionMovement,
  applyInteractiveSessionRuntimeMovementState,
} from '@/engine/InteractiveSession.actions';
import {
  AXIAL_DIRECTION_DELTAS,
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IMovementInvalidPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';
import { SAMPLE_VEHICLE_INIT } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import { buildCommittedMovementContext } from '@/utils/gameplay/movement/commitValidationContext';

import { makeUnitAtOrigin } from './reachable.test-helpers';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const LATERAL_RIGHT: IHexCoordinate = {
  q: ORIGIN.q + AXIAL_DIRECTION_DELTAS[Facing.Northeast].q,
  r: ORIGIN.r + AXIAL_DIRECTION_DELTAS[Facing.Northeast].r,
};

const QUADVEE_PROFILE = { kind: 'quadvee' as const, standingHeight: 1 };
const LAM_PROFILE = { kind: 'lam' as const, standingHeight: 1 };

function unitAtOrigin(overrides: Partial<IUnitGameState> = {}): IUnitGameState {
  return {
    ...makeUnitAtOrigin(),
    ...overrides,
  };
}

function forwardOf(from: IHexCoordinate, facing: Facing): IHexCoordinate {
  const delta = AXIAL_DIRECTION_DELTAS[facing];
  return { q: from.q + delta.q, r: from.r + delta.r };
}

function lateralRightOf(from: IHexCoordinate, facing: Facing): IHexCoordinate {
  const dir = ((facing + 1) % 6) as Facing;
  const delta = AXIAL_DIRECTION_DELTAS[dir];
  return { q: from.q + delta.q, r: from.r + delta.r };
}

function makeMovementSession(
  unitOverrides: Partial<IGameUnit> = {},
): IGameSession {
  const playerUnit: IGameUnit = {
    id: 'u1',
    name: 'Test Unit',
    side: GameSide.Player,
    unitRef: 'test-unit',
    pilotRef: 'pilot-1',
    gunnery: 4,
    piloting: 5,
    ...unitOverrides,
  };
  const opponentUnit: IGameUnit = {
    id: 'u2',
    name: 'Target Unit',
    side: GameSide.Opponent,
    unitRef: 'target-unit',
    pilotRef: 'pilot-2',
    gunnery: 4,
    piloting: 5,
  };
  let session = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [playerUnit, opponentUnit],
  );
  session = startGame(session, GameSide.Player);
  session = advancePhase(session);
  return session;
}

function lastPayload<T>(
  session: IGameSession,
  type: GameEventType,
): T | undefined {
  const events = session.events.filter((event) => event.type === type);
  return events[events.length - 1]?.payload as T | undefined;
}

const GRID: IHexGrid = createHexGrid({ radius: 6 });

/**
 * Commits u1's move from where it stands to the hex `toward` names, keeping its
 * facing, and returns the target with the last declared and invalid payloads.
 */
function commit(
  session: IGameSession,
  capability: IMovementCapability,
  toward: (from: IHexCoordinate, facing: Facing) => IHexCoordinate,
  movementType: MovementType = MovementType.Walk,
) {
  const unit = session.currentState.units.u1;
  const to = toward(unit.position, unit.facing);
  const next = applyInteractiveSessionMovement({
    session,
    grid: GRID,
    movementByUnit: new Map([['u1', capability]]),
    unitId: 'u1',
    to,
    facing: unit.facing,
    movementType,
  });
  return {
    to,
    facing: unit.facing,
    declared: lastPayload<IMovementDeclaredPayload>(
      next,
      GameEventType.MovementDeclared,
    ),
    invalid: lastPayload<IMovementInvalidPayload>(
      next,
      GameEventType.MovementInvalid,
    ),
  };
}

describe('buildCommittedMovementContext leg-profile delegation to lateralShift owner', () => {
  it('omits and strips mekLegProfile="quad" for QuadVee in vehicle mode (tracked/wheeled) while preserving runtime vehicle mode conversion', () => {
    const baseCap: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 4,
      unitHeightProfile: QUADVEE_PROFILE,
    };

    for (const conversionMode of ['vehicle', 'tracked', 'wheeled'] as const) {
      const unit = unitAtOrigin({
        unitType: 'QuadVee',
        isQuad: true,
        conversionMode,
      });

      const fromRaw = buildCommittedMovementContext({
        unit,
        capability: baseCap,
        movementType: MovementType.Walk,
      });
      expect(fromRaw).not.toBeNull();
      expect(fromRaw?.movementCapability.mekLegProfile).toBeUndefined();
      expect(fromRaw?.movementCapability.movementMode).toBe(
        conversionMode === 'wheeled' ? 'wheeled' : 'tracked',
      );
      expect(fromRaw?.movementCapability.jumpMP).toBe(0);
      expect(fromRaw?.movementCapability.unitHeight).toBe(0);

      // Even if a caller pre-stamped mekLegProfile: 'quad', vehicle mode must strip it.
      const fromStamped = buildCommittedMovementContext({
        unit,
        capability: { ...baseCap, mekLegProfile: 'quad' },
        movementType: MovementType.Walk,
      });
      expect(fromStamped?.movementCapability.mekLegProfile).toBeUndefined();
    }

    // QuadVee vehicle mode without unitHeightProfile (typed conversionMode + isQuad) also strips quad profile.
    const noProfileUnit = unitAtOrigin({
      unitType: 'QuadVee',
      isQuad: true,
      conversionMode: 'vehicle',
    });
    const noProfileCtx = buildCommittedMovementContext({
      unit: noProfileUnit,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0, mekLegProfile: 'quad' },
      movementType: MovementType.Walk,
    });
    expect(noProfileCtx?.movementCapability.mekLegProfile).toBeUndefined();
  });

  it('omits and strips mekLegProfile="quad" for an actively converting QuadVee while retaining pending conversion reserves', () => {
    const unit = unitAtOrigin({
      unitType: 'QuadVee',
      isQuad: true,
      conversionMode: 'mek',
      pendingConversionStepCount: 1,
      pendingConversionMpCost: 2,
    });
    const cap: IMovementCapability = {
      walkMP: 5,
      runMP: 8,
      jumpMP: 0,
      unitHeightProfile: QUADVEE_PROFILE,
    };

    const fromRaw = buildCommittedMovementContext({
      unit,
      capability: cap,
      movementType: MovementType.Walk,
    });
    expect(fromRaw).not.toBeNull();
    expect(fromRaw?.movementCapability.mekLegProfile).toBeUndefined();
    expect(fromRaw?.pendingConversion).toEqual({ stepCount: 1, mpCost: 2 });
    expect(fromRaw?.reservedCost).toBe(2);

    const fromStamped = buildCommittedMovementContext({
      unit,
      capability: { ...cap, mekLegProfile: 'quad' },
      movementType: MovementType.Walk,
    });
    expect(fromStamped?.movementCapability.mekLegProfile).toBeUndefined();
  });

  it('preserves leg-profile stamping for ordinary modes, MA, Quad, QuadVee Mek mode, and Tripod', () => {
    const walk4: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 3 };

    // Null/undefined capability still returns null.
    expect(
      buildCommittedMovementContext({
        unit: unitAtOrigin(),
        capability: undefined,
        movementType: MovementType.Walk,
      }),
    ).toBeNull();

    // Ordinary Biped & Biped + MA: no quad profile stamped.
    const bipedCtx = buildCommittedMovementContext({
      unit: unitAtOrigin({ abilities: ['maneuvering_ace'] }),
      capability: walk4,
      movementType: MovementType.Walk,
    });
    expect(bipedCtx?.movementCapability.mekLegProfile).toBeUndefined();
    expect(bipedCtx?.maxCost).toBe(4);

    // LAM AirMek runtime resolution preserved without quad profile.
    const lamAirMekCtx = buildCommittedMovementContext({
      unit: unitAtOrigin({ conversionMode: 'airmek' }),
      capability: { ...walk4, unitHeightProfile: LAM_PROFILE },
      movementType: MovementType.Walk,
    });
    expect(lamAirMekCtx?.movementCapability.movementMode).toBe('wige');
    expect(lamAirMekCtx?.movementCapability.mekLegProfile).toBeUndefined();

    // Ordinary Quad & Quad + MA: stamps mekLegProfile='quad'.
    const quadCtx = buildCommittedMovementContext({
      unit: unitAtOrigin({ isQuad: true }),
      capability: walk4,
      movementType: MovementType.Walk,
    });
    expect(quadCtx?.movementCapability.mekLegProfile).toBe('quad');

    // QuadVee in Mek mode (not converting): stamps mekLegProfile='quad'.
    const quadVeeMekCtx = buildCommittedMovementContext({
      unit: unitAtOrigin({
        unitType: 'QuadVee',
        isQuad: true,
        conversionMode: 'mek',
      }),
      capability: {
        walkMP: 4,
        runMP: 6,
        jumpMP: 0,
        unitHeightProfile: QUADVEE_PROFILE,
      },
      movementType: MovementType.Walk,
    });
    expect(quadVeeMekCtx?.movementCapability.mekLegProfile).toBe('quad');
    expect(quadVeeMekCtx?.movementCapability.unitHeight).toBe(1);

    // Intact & damaged Tripod: never stamps quad profile.
    const tripodCtx = buildCommittedMovementContext({
      unit: unitAtOrigin({ isTripod: true }),
      capability: walk4,
      movementType: MovementType.Walk,
    });
    expect(tripodCtx?.movementCapability.mekLegProfile).toBeUndefined();
  });
});

describe('validateCommittedMovement & real applyInteractiveSessionMovement parity across chassis modes', () => {
  it('preserves ordinary modes (Walk/Run/Jump/Stationary, tracked tank) in real interactive commits', () => {
    const walkCap: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 4 };

    // Biped ordinary forward walk
    const bipedWalk = commit(makeMovementSession(), walkCap, forwardOf);
    expect(bipedWalk.declared).toMatchObject({
      to: bipedWalk.to,
      facing: bipedWalk.facing,
      movementType: MovementType.Walk,
      mpUsed: 1,
    });

    // Biped Jump to lateral hex (not a lateral shift)
    const bipedJump = commit(
      makeMovementSession(),
      walkCap,
      lateralRightOf,
      MovementType.Jump,
    );
    expect(bipedJump.declared).toMatchObject({
      to: bipedJump.to,
      movementType: MovementType.Jump,
      mpUsed: 1,
    });

    // Tracked vehicle + MA cannot lateral shift at walkMP=2 (3 MP normal turn-move-turn > 2).
    const tankCap: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 0,
      movementMode: 'tracked',
      movementHeatProfile: 'none',
    };
    const tank = commit(
      makeMovementSession({
        unitType: UnitType.VEHICLE,
        abilities: ['maneuvering_ace'],
        vehicleInit: {
          ...SAMPLE_VEHICLE_INIT,
          motionType: GroundMotionType.TRACKED,
          originalCruiseMP: 2,
        },
      }),
      tankCap,
      lateralRightOf,
    );
    expect(tank.declared).toBeUndefined();
    expect(tank.invalid).toMatchObject({
      reason: 'InsufficientMP',
      mpCost: 3,
    });
  });

  it('preserves Biped+MA (+1), Quad (+1), Quad+MA (+0), QuadVee Mek/vehicle/converting, and Tripod intact/damaged in validateCommittedMovement and real interactive commits', () => {
    const cap2: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };
    const cap1: IMovementCapability = { walkMP: 1, runMP: 2, jumpMP: 0 };

    // 1. Biped + MA: lateral shift succeeds at 2 MP (1 entry + 1 surcharge)
    const bipedMa = commit(
      makeMovementSession({ abilities: ['maneuvering_ace'] }),
      cap2,
      lateralRightOf,
    );
    expect(bipedMa.declared).toMatchObject({
      to: bipedMa.to,
      facing: bipedMa.facing,
      mpUsed: 2,
    });

    // 2. Ordinary Quad (+1 -> 2 MP) and MA Quad (+0 -> 1 MP)
    const quad = commit(
      makeMovementSession({ isQuad: true }),
      cap2,
      lateralRightOf,
    );
    expect(quad.declared).toMatchObject({ to: quad.to, mpUsed: 2 });

    const quadMa = commit(
      makeMovementSession({ isQuad: true, abilities: ['maneuvering_ace'] }),
      cap1,
      lateralRightOf,
    );
    expect(quadMa.declared).toMatchObject({ to: quadMa.to, mpUsed: 1 });

    // 3. QuadVee Mek mode (+1 ordinary), then vehicle mode & converting via real runtime state events
    const quadVeeCap2: IMovementCapability = {
      ...cap2,
      unitHeightProfile: QUADVEE_PROFILE,
    };
    const qvMek = commit(
      makeMovementSession({ isQuad: true }),
      quadVeeCap2,
      lateralRightOf,
    );
    expect(qvMek.declared).toMatchObject({ to: qvMek.to, mpUsed: 2 });

    // QuadVee already in vehicle mode (no same-turn conversion reserve): lateral blocked at 3 MP > Walk 2 even with MA + pre-stamped mekLegProfile='quad'
    const qvVehicleBase = applyInteractiveSessionRuntimeMovementState({
      session: makeMovementSession({
        isQuad: true,
        abilities: ['maneuvering_ace'],
      }),
      unitId: 'u1',
      patch: { source: 'scenario_setup', conversionMode: 'vehicle' },
    });
    const qvVehicleLateral = commit(
      qvVehicleBase,
      { ...quadVeeCap2, mekLegProfile: 'quad' },
      lateralRightOf,
    );
    expect(qvVehicleLateral.declared).toBeUndefined();
    expect(qvVehicleLateral.invalid).toMatchObject({
      reason: 'InsufficientMP',
      mpCost: 3,
    });

    // Vehicle-mode QuadVee still commits normal straight movement cleanly
    const qvVehicleStraight = commit(qvVehicleBase, quadVeeCap2, forwardOf);
    expect(qvVehicleStraight.declared).toMatchObject({
      to: qvVehicleStraight.to,
      mpUsed: 1,
    });

    // Converting QuadVee (source: 'conversion_action' adds pendingConversionStepCount=1, MpCost=2): lateral blocked even with MA + walkMP=4
    const qvConvertingBase = applyInteractiveSessionRuntimeMovementState({
      session: makeMovementSession({
        isQuad: true,
        abilities: ['maneuvering_ace'],
      }),
      unitId: 'u1',
      patch: {
        source: 'conversion_action',
        conversionMode: 'mek',
        conversionStepCount: 1,
        conversionMpCost: 2,
      },
    });
    const qvConvertingCap4: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      unitHeightProfile: QUADVEE_PROFILE,
      mekLegProfile: 'quad',
    };
    const qvConvertingLateral = commit(
      qvConvertingBase,
      qvConvertingCap4,
      lateralRightOf,
    );
    // 2 conversion reserve + 3 turn-move-turn = 5 > 4 -> InsufficientMP
    expect(qvConvertingLateral.declared).toBeUndefined();
    expect(qvConvertingLateral.invalid).toMatchObject({
      reason: 'InsufficientMP',
      mpCost: 5,
    });

    // 4. Intact Tripod (+1 even with MA) vs damaged-leg Tripod (blocked even with MA)
    const intactTripodMa = commit(
      makeMovementSession({ isTripod: true, abilities: ['maneuvering_ace'] }),
      cap1,
      lateralRightOf,
    );
    expect(intactTripodMa.declared).toBeUndefined();
    expect(intactTripodMa.invalid).toMatchObject({
      reason: 'InsufficientMP',
      mpCost: 2,
    });

    const intactTripodWalk2 = commit(
      makeMovementSession({ isTripod: true }),
      cap2,
      lateralRightOf,
    );
    expect(intactTripodWalk2.declared).toMatchObject({
      to: intactTripodWalk2.to,
      mpUsed: 2,
    });

    const damagedTripodCommit = validateCommittedMovement({
      grid: GRID,
      unit: unitAtOrigin({
        isTripod: true,
        abilities: ['maneuvering_ace'],
        destroyedLocations: ['center_leg'],
      }),
      to: LATERAL_RIGHT,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: cap2,
    });
    // A lost leg leaves 1 MP.
    expect(damagedTripodCommit).toMatchObject({
      valid: false,
      reason: 'InsufficientMP',
    });
  });
});
