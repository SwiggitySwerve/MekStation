/**
 * Targeted audit tests for single-step forward lateral shifts (G9).
 *
 * Traces named stages with real `planMovement`, `validateCommittedMovement`,
 * live `applyInteractiveSessionMovement`, and `SimulationRunner`
 * (`runScriptedMove`) commits/events, verifying zero false findings for valid
 * lateral moves while preserving real off-by-one and non-qualifying detection.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` references
 * (`goalPins.megamek`, `config/reference-policy/derivation.json`), under
 * `megamek/src/megamek/common/`:
 * - `moves/MovePath.java:271-292` (`canShift`: QuadMek excluding vehicle-mode
 *   or converting QuadVee, BipedMek + Maneuvering Ace, intact TripodMek with
 *   `countBadLegs() == 0`, non-jumping).
 * - `moves/LateralStep.java:50-66` (forward lateral step preserves facing).
 * - `moves/SideStepStep.java:47-58` (`+0` for QuadMek + MA, `+1` otherwise).
 * - `moves/MoveStep.java:575-580,899,3293,3405-3577,4091-4103` (distance, MP
 *   accumulation, terrain/elevation entry, Run step-1 water entry).
 * - `moves/GetUpStep.java:62-63`, `moves/TurnStep.java:76-96` (post-stand-up
 *   free initial turns and strict `< normalTurningCost` tie boundary).
 * - `units/Infantry.java:751-755` (infantry/BA never shift).
 */
import { describe, expect, it } from '@jest/globals';

import { applyInteractiveSessionMovement } from '@/engine/InteractiveSession.actions.movement';
import { runScriptedMove } from '@/simulation/runner/__tests__/movementPhase.behavior.test-helpers';
import {
  AXIAL_DIRECTION_DELTAS,
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  TerrainType,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IMovementInvalidPayload,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createDamageAppliedEvent } from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';

import {
  auditMovementCalculation,
  observeMovementDeclaredPayload,
  observeMovementInvalidPayload,
  observeRouteLeg,
  type IMovementCalculationAudit,
} from '../calculationAudit';
import { movementCostContextForCapability } from '../calculations';
import { groundTurnRulesForUnit } from '../groundTurnRules';
import { getHullDownExitCost } from '../hullDownExit';
import { routeLeg } from '../intentRouting';
import {
  lateralShiftUnitContextForUnit,
  resolveMovementCapabilityWithUnitLegProfile,
} from '../lateralShift';
import { planMovement } from '../validation';
import {
  createHexGrid,
  setHex,
  terrainStringFromFeatures,
  validateCommittedMovement,
} from './reachable.test-helpers';

const START: IHexCoordinate = { q: -2, r: 5 };
const stepDir = (facing: Facing): IHexCoordinate => ({
  q: START.q + AXIAL_DIRECTION_DELTAS[facing].q,
  r: START.r + AXIAL_DIRECTION_DELTAS[facing].r,
});
const NE1 = stepDir(Facing.Northeast);
const NW1 = stepDir(Facing.Northwest);
const SE1 = stepDir(Facing.Southeast);

const LIGHT_WOODS = terrainStringFromFeatures([
  { type: TerrainType.LightWoods, level: 1 },
]);
const WATER_1 = terrainStringFromFeatures([
  { type: TerrainType.Water, level: 1 },
]);

function createMovementSession(
  unitOverrides: Partial<IGameUnit> = {},
  optionalRules: readonly string[] = [],
): IGameSession {
  const units: IGameUnit[] = [
    {
      id: 'u1',
      name: 'u1',
      side: GameSide.Player,
      unitRef: 'u1',
      pilotRef: 'u1-pilot',
      gunnery: 4,
      piloting: 5,
      ...unitOverrides,
    },
    {
      id: 'enemy',
      name: 'enemy',
      side: GameSide.Opponent,
      unitRef: 'enemy',
      pilotRef: 'enemy-pilot',
      gunnery: 4,
      piloting: 5,
    },
  ];
  let session = createGameSession(
    {
      mapRadius: 10,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [...optionalRules],
    },
    units,
  );
  session = startGame(session, GameSide.Player);
  session = advancePhase(session);
  return session;
}

function advanceToNextTurnMovement(
  session: IGameSession,
  grid: IHexGrid,
  capability: IMovementCapability,
): IGameSession {
  let next = applyInteractiveSessionMovement({
    session,
    grid,
    movementByUnit: new Map([
      ['u1', capability],
      ['enemy', capability],
    ]),
    unitId: 'enemy',
    to: session.currentState.units.enemy.position,
    facing: session.currentState.units.enemy.facing,
    movementType: MovementType.Stationary,
  });
  for (let i = 0; i < 8; i++) {
    next = advancePhase(next);
    if (
      next.currentState.turn > session.currentState.turn &&
      next.currentState.phase === GamePhase.Movement
    ) {
      return next;
    }
  }
  throw new Error('Failed to advance to next turn Movement phase');
}

function commitAndObserve(input: {
  readonly session: IGameSession;
  readonly grid: IHexGrid;
  readonly capability: IMovementCapability;
  readonly to: IHexCoordinate;
  readonly facing: Facing;
  readonly movementType: MovementType;
  readonly path?: readonly IHexCoordinate[];
}) {
  const next = applyInteractiveSessionMovement({
    session: input.session,
    grid: input.grid,
    movementByUnit: new Map([['u1', input.capability]]),
    unitId: 'u1',
    to: input.to,
    facing: input.facing,
    movementType: input.movementType,
    path: input.path,
  });
  const appended = next.events.slice(input.session.events.length);
  const declared = appended.find(
    (event) => event.type === GameEventType.MovementDeclared,
  );
  if (declared) {
    return observeMovementDeclaredPayload(
      declared.payload as IMovementDeclaredPayload,
    );
  }
  const invalid = appended.find(
    (event) => event.type === GameEventType.MovementInvalid,
  );
  if (invalid) {
    return observeMovementInvalidPayload(
      invalid.payload as IMovementInvalidPayload,
    );
  }
  return null;
}

function expectZeroFindings(audit: IMovementCalculationAudit): void {
  expect(audit.summary.findings).toBe(0);
  expect(audit.summary.firstFinding).toBeNull();
  expect(audit.earliestFinding).toBeNull();
  expect(audit.earliestHandoff).toBeNull();
  expect(audit.cancellations).toEqual([]);
  expect(audit.unsupportedOrMissingStages).toEqual([]);
  expect(
    audit.stages.every(
      (stage) => stage.status === 'exact' && stage.rawDelta === 0,
    ),
  ).toBe(true);
}

function expectExactStages(
  audit: IMovementCalculationAudit,
  expectedByStageId: Readonly<Record<string, number>>,
): void {
  const byId = new Map(audit.stages.map((entry) => [entry.id, entry]));
  for (const [stageId, expected] of Object.entries(expectedByStageId)) {
    const stage = byId.get(stageId);
    expect({ stageId, stage }).toMatchObject({
      stageId,
      stage: {
        id: stageId,
        status: 'exact',
        expected,
        actual: expected,
        rawDelta: 0,
      },
    });
  }
}

describe('movement calculation audit: single-step forward lateral shifts (G9)', () => {
  it('traces ordinary QuadMek (Goliath) forward lateral right and left across planMovement, validateCommittedMovement and live commit with zero findings', () => {
    const grid = createHexGrid({ radius: 10 });
    const session = createMovementSession({
      unitType: UnitType.BATTLEMECH,
      isQuad: true,
    });
    const quad = session.currentState.units.u1;
    const baseCap: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };
    const capability = resolveMovementCapabilityWithUnitLegProfile(
      quad,
      baseCap,
    )!;
    const turnRules = groundTurnRulesForUnit(quad, capability);
    const context = movementCostContextForCapability(
      MovementType.Walk,
      capability,
      {
        pilotAbilities: quad.abilities,
        lateralShiftUnit: lateralShiftUnitContextForUnit(quad, capability),
      },
    );

    for (const dest of [NE1, NW1]) {
      const path: readonly IHexCoordinate[] = [START, dest];
      const planned = planMovement({
        grid,
        position: {
          unitId: quad.id,
          coord: START,
          facing: Facing.North,
          prone: false,
        },
        destination: dest,
        newFacing: Facing.North,
        movementType: MovementType.Walk,
        capability,
        movementContext: context,
        turnRules,
      });
      const commitValidation = validateCommittedMovement({
        grid,
        unit: quad,
        to: dest,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability,
      });
      const committed = commitAndObserve({
        session,
        grid,
        capability,
        to: dest,
        facing: Facing.North,
        movementType: MovementType.Walk,
      });

      expect(planned).toMatchObject({ valid: true, mpCost: 2 });
      expect(commitValidation).toMatchObject({ valid: true, mpCost: 2, path });
      expect(committed).toMatchObject({
        valid: true,
        mpUsed: 2,
        hexesMoved: 1,
        path,
      });

      const audit = auditMovementCalculation({
        grid,
        path,
        movementType: 'walk',
        context,
        fromFacing: Facing.North,
        toFacing: Facing.North,
        turnRules,
        reserved: 0,
        observations: {
          validation: planned,
          commitValidation,
          committed,
        },
      });

      expectZeroFindings(audit);
      expect(audit.totals).toEqual({
        hexes: 1,
        entryMp: 1,
        arrivalTurningMp: 0,
        finalFacingTurningMp: 0,
        totalTurningMp: 0,
        lateralSurchargeMp: 1,
        reservedMp: 0,
        arrivalTotalMp: 2,
        totalMp: 2,
      });
      expectExactStages(audit, {
        'movement.step.1.base': 1,
        'movement.step.1.terrain': 0,
        'movement.step.1.elevation': 0,
        'movement.step.1.subtotal': 1,
        'movement.step.1.turn': 0,
        'movement.step.1.lateral_surcharge': 1,
        'movement.step.1.total': 2,
        'movement.path.hexes': 1,
        'movement.path.entry': 1,
        'movement.path.turning.arrival': 0,
        'movement.path.turning.final_facing': 0,
        'movement.path.turning.total': 0,
        'movement.path.lateral_surcharge': 1,
        'movement.path.reserved': 0,
        'movement.path.arrival_mp': 2,
        'movement.path.mp': 2,
        'movement.handoff.validation.mp': 2,
        'movement.handoff.commit_validation.steps': 1,
        'movement.handoff.commit_validation.path_mismatch': 0,
        'movement.handoff.commit_validation.validator_disagreement': 0,
        'movement.handoff.commit_validation.mp': 2,
        'movement.handoff.committed.steps': 1,
        'movement.handoff.committed.path_mismatch': 0,
        'movement.handoff.committed.hexes_moved': 1,
        'movement.handoff.committed.mp': 2,
      });
    }
  });

  it('traces terrain + elevation and Run step-1 water lateral shifts on QuadMek with zero findings', () => {
    const session = createMovementSession({
      unitType: UnitType.BATTLEMECH,
      isQuad: true,
    });
    const quad = session.currentState.units.u1;
    const capability = resolveMovementCapabilityWithUnitLegProfile(quad, {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
    })!;
    const turnRules = groundTurnRulesForUnit(quad, capability);

    // 1. Light Woods (+1) + Elevation 0->1 (+1) + Base (1) + Quad lateral surcharge (+1) = 4 MP.
    const woodsHillGrid = setHex(
      createHexGrid({ radius: 10 }),
      NE1,
      LIGHT_WOODS,
      1,
    );
    const walkContext = movementCostContextForCapability(
      MovementType.Walk,
      capability,
      {
        lateralShiftUnit: lateralShiftUnitContextForUnit(quad, capability),
      },
    );
    const path: readonly IHexCoordinate[] = [START, NE1];
    const woodsPlanned = planMovement({
      grid: woodsHillGrid,
      position: {
        unitId: quad.id,
        coord: START,
        facing: Facing.North,
        prone: false,
      },
      destination: NE1,
      newFacing: Facing.North,
      movementType: MovementType.Walk,
      capability,
      movementContext: walkContext,
      turnRules,
    });
    const woodsCommitValidation = validateCommittedMovement({
      grid: woodsHillGrid,
      unit: quad,
      to: NE1,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability,
      path,
    });
    const woodsCommitted = commitAndObserve({
      session,
      grid: woodsHillGrid,
      capability,
      to: NE1,
      facing: Facing.North,
      movementType: MovementType.Walk,
      path,
    });

    const woodsAudit = auditMovementCalculation({
      grid: woodsHillGrid,
      path,
      movementType: 'walk',
      context: walkContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      turnRules,
      reserved: 0,
      observations: {
        validation: woodsPlanned,
        commitValidation: woodsCommitValidation,
        committed: woodsCommitted,
      },
    });
    expectZeroFindings(woodsAudit);
    expectExactStages(woodsAudit, {
      'movement.step.1.base': 1,
      'movement.step.1.terrain': 1,
      'movement.step.1.elevation': 1,
      'movement.step.1.subtotal': 3,
      'movement.step.1.turn': 0,
      'movement.step.1.lateral_surcharge': 1,
      'movement.step.1.total': 4,
      'movement.path.entry': 3,
      'movement.path.lateral_surcharge': 1,
      'movement.path.mp': 4,
      'movement.handoff.validation.mp': 4,
      'movement.handoff.commit_validation.mp': 4,
      'movement.handoff.committed.mp': 4,
    });

    // 2. Run step-1 Depth-1 water (`MoveStep.java:4091-4103`):
    //    Base (1) + Water Depth-1 (+1) + Quad lateral surcharge (+1) = 3 MP.
    const waterGrid = setHex(createHexGrid({ radius: 10 }), NE1, WATER_1, 0);
    const runContext = movementCostContextForCapability(
      MovementType.Run,
      capability,
      {
        lateralShiftUnit: lateralShiftUnitContextForUnit(quad, capability),
      },
    );
    const waterPlanned = planMovement({
      grid: waterGrid,
      position: {
        unitId: quad.id,
        coord: START,
        facing: Facing.North,
        prone: false,
      },
      destination: NE1,
      newFacing: Facing.North,
      movementType: MovementType.Run,
      capability,
      movementContext: runContext,
      turnRules,
    });
    const waterCommitValidation = validateCommittedMovement({
      grid: waterGrid,
      unit: quad,
      to: NE1,
      facing: Facing.North,
      movementType: MovementType.Run,
      capability,
      path,
    });
    const waterCommitted = commitAndObserve({
      session,
      grid: waterGrid,
      capability,
      to: NE1,
      facing: Facing.North,
      movementType: MovementType.Run,
      path,
    });
    const waterAudit = auditMovementCalculation({
      grid: waterGrid,
      path,
      movementType: 'run',
      context: runContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      turnRules,
      reserved: 0,
      observations: {
        validation: waterPlanned,
        commitValidation: waterCommitValidation,
        committed: waterCommitted,
      },
    });
    expectZeroFindings(waterAudit);
    expectExactStages(waterAudit, {
      'movement.step.1.base': 1,
      'movement.step.1.terrain': 1,
      'movement.step.1.subtotal': 2,
      'movement.step.1.lateral_surcharge': 1,
      'movement.step.1.total': 3,
      'movement.path.mp': 3,
      'movement.handoff.validation.mp': 3,
      'movement.handoff.commit_validation.mp': 3,
      'movement.handoff.committed.mp': 3,
    });
  });

  it('traces Maneuvering Ace QuadMek (+0 surcharge), BipedMek+MA (+1), intact TripodMek (+1), and SimulationRunner turningMpCost=0 with zero findings', () => {
    const grid = createHexGrid({ radius: 10 });
    const path: readonly IHexCoordinate[] = [START, NE1];

    // 1. MA QuadMek (`SideStepStep.java:51-52`: +0 surcharge -> 1 MP total).
    const maQuadSession = createMovementSession({
      unitType: UnitType.BATTLEMECH,
      isQuad: true,
      abilities: ['maneuvering_ace'],
    });
    const maQuad = maQuadSession.currentState.units.u1;
    const maQuadCap = resolveMovementCapabilityWithUnitLegProfile(maQuad, {
      walkMP: 1,
      runMP: 2,
      jumpMP: 0,
    })!;
    const maQuadTurnRules = groundTurnRulesForUnit(maQuad, maQuadCap);
    const maQuadContext = movementCostContextForCapability(
      MovementType.Walk,
      maQuadCap,
      {
        pilotAbilities: maQuad.abilities,
        lateralShiftUnit: lateralShiftUnitContextForUnit(maQuad, maQuadCap),
      },
    );
    const maQuadPlanned = planMovement({
      grid,
      position: {
        unitId: maQuad.id,
        coord: START,
        facing: Facing.North,
        prone: false,
      },
      destination: NE1,
      newFacing: Facing.North,
      movementType: MovementType.Walk,
      capability: maQuadCap,
      movementContext: maQuadContext,
      turnRules: maQuadTurnRules,
    });
    const maQuadCommitVal = validateCommittedMovement({
      grid,
      unit: maQuad,
      to: NE1,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: maQuadCap,
      path,
    });
    const maQuadCommitted = commitAndObserve({
      session: maQuadSession,
      grid,
      capability: maQuadCap,
      to: NE1,
      facing: Facing.North,
      movementType: MovementType.Walk,
      path,
    });
    const maQuadAudit = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      context: maQuadContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      turnRules: maQuadTurnRules,
      reserved: 0,
      observations: {
        validation: maQuadPlanned,
        commitValidation: maQuadCommitVal,
        committed: maQuadCommitted,
      },
    });
    expectZeroFindings(maQuadAudit);
    expect(maQuadAudit.totals).toEqual({
      hexes: 1,
      entryMp: 1,
      arrivalTurningMp: 0,
      finalFacingTurningMp: 0,
      totalTurningMp: 0,
      lateralSurchargeMp: 0,
      reservedMp: 0,
      arrivalTotalMp: 1,
      totalMp: 1,
    });
    expectExactStages(maQuadAudit, {
      'movement.step.1.lateral_surcharge': 0,
      'movement.step.1.total': 1,
      'movement.path.lateral_surcharge': 0,
      'movement.path.mp': 1,
      'movement.handoff.validation.mp': 1,
      'movement.handoff.commit_validation.mp': 1,
      'movement.handoff.committed.mp': 1,
    });

    // 2. BipedMek + Maneuvering Ace (`MovePath.java:281-282`, `SideStepStep.java:56`: +1 -> 2 MP).
    const maBipedSession = createMovementSession({
      unitType: UnitType.BATTLEMECH,
      abilities: ['maneuvering_ace'],
    });
    const maBiped = maBipedSession.currentState.units.u1;
    const maBipedCap: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };
    const maBipedTurnRules = groundTurnRulesForUnit(maBiped, maBipedCap);
    const maBipedContext = movementCostContextForCapability(
      MovementType.Walk,
      maBipedCap,
      {
        pilotAbilities: maBiped.abilities,
        lateralShiftUnit: lateralShiftUnitContextForUnit(maBiped, maBipedCap),
      },
    );
    const maBipedAudit = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      context: maBipedContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      turnRules: maBipedTurnRules,
      reserved: 0,
      observations: {
        validation: planMovement({
          grid,
          position: {
            unitId: maBiped.id,
            coord: START,
            facing: Facing.North,
            prone: false,
          },
          destination: NE1,
          newFacing: Facing.North,
          movementType: MovementType.Walk,
          capability: maBipedCap,
          movementContext: maBipedContext,
          turnRules: maBipedTurnRules,
        }),
        commitValidation: validateCommittedMovement({
          grid,
          unit: maBiped,
          to: NE1,
          facing: Facing.North,
          movementType: MovementType.Walk,
          capability: maBipedCap,
          path,
        }),
        committed: commitAndObserve({
          session: maBipedSession,
          grid,
          capability: maBipedCap,
          to: NE1,
          facing: Facing.North,
          movementType: MovementType.Walk,
          path,
        }),
      },
    });
    expectZeroFindings(maBipedAudit);
    expectExactStages(maBipedAudit, {
      'movement.step.1.lateral_surcharge': 1,
      'movement.path.mp': 2,
      'movement.handoff.validation.mp': 2,
      'movement.handoff.commit_validation.mp': 2,
      'movement.handoff.committed.mp': 2,
    });

    // 3. Intact TripodMek (even with MA, `SideStepStep.java:51-57` charges +1 -> 2 MP).
    const tripodSession = createMovementSession({
      unitType: UnitType.BATTLEMECH,
      isTripod: true,
      abilities: ['maneuvering_ace'],
    });
    const tripod = tripodSession.currentState.units.u1;
    const tripodCap: IMovementCapability = { walkMP: 3, runMP: 5, jumpMP: 0 };
    const tripodTurnRules = groundTurnRulesForUnit(tripod, tripodCap);
    const tripodContext = movementCostContextForCapability(
      MovementType.Walk,
      tripodCap,
      {
        pilotAbilities: tripod.abilities,
        lateralShiftUnit: lateralShiftUnitContextForUnit(tripod, tripodCap),
      },
    );
    const tripodAudit = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      context: tripodContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      turnRules: tripodTurnRules,
      reserved: 0,
      observations: {
        validation: planMovement({
          grid,
          position: {
            unitId: tripod.id,
            coord: START,
            facing: Facing.North,
            prone: false,
          },
          destination: NE1,
          newFacing: Facing.North,
          movementType: MovementType.Walk,
          capability: tripodCap,
          movementContext: tripodContext,
          turnRules: tripodTurnRules,
        }),
        commitValidation: validateCommittedMovement({
          grid,
          unit: tripod,
          to: NE1,
          facing: Facing.North,
          movementType: MovementType.Walk,
          capability: tripodCap,
        }),
        committed: commitAndObserve({
          session: tripodSession,
          grid,
          capability: tripodCap,
          to: NE1,
          facing: Facing.North,
          movementType: MovementType.Walk,
        }),
      },
    });
    expectZeroFindings(tripodAudit);
    expectExactStages(tripodAudit, {
      'movement.step.1.lateral_surcharge': 1,
      'movement.path.mp': 2,
      'movement.handoff.validation.mp': 2,
      'movement.handoff.commit_validation.mp': 2,
      'movement.handoff.committed.mp': 2,
    });

    // 4. SimulationRunner real MovementDeclared with explicit `turningMpCost: 0`
    //    and hull-down MA QuadMek reserve (`2 exit + 1 entry + 0 surcharge = 3 MP`).
    const origin: IHexCoordinate = { q: 0, r: 0 };
    const runnerDest: IHexCoordinate = {
      q: AXIAL_DIRECTION_DELTAS[Facing.Northeast].q,
      r: AXIAL_DIRECTION_DELTAS[Facing.Northeast].r,
    };
    const runnerCap: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      mekLegProfile: 'quad',
    };
    const runnerOutcome = runScriptedMove(
      grid,
      runnerDest,
      {
        facing: Facing.North,
        secondaryFacing: Facing.North,
        hullDown: true,
        isQuad: true,
        abilities: ['maneuvering_ace'],
      },
      {
        movementType: MovementType.Walk,
        facing: Facing.North,
        capability: runnerCap,
      },
    );
    const runnerDeclared = runnerOutcome.events.find(
      (event) => event.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(runnerDeclared).toMatchObject({
      mpUsed: 3,
      turningMpCost: 0,
      hexesMoved: 1,
    });
    const runnerContext = movementCostContextForCapability(
      MovementType.Walk,
      runnerCap,
      {
        pilotAbilities: ['maneuvering_ace'],
        lateralShiftUnit: { isQuad: true },
      },
    );
    const runnerAudit = auditMovementCalculation({
      grid,
      path: [origin, runnerDest],
      movementType: 'walk',
      context: runnerContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      startsAfterStanding: true,
      reserved: { standing: 2, total: 2 },
      observations: {
        committed: observeMovementDeclaredPayload(runnerDeclared),
      },
    });
    expectZeroFindings(runnerAudit);
    expectExactStages(runnerAudit, {
      'movement.step.1.turn': 0,
      'movement.step.1.lateral_surcharge': 0,
      'movement.step.1.total': 1,
      'movement.path.reserved': 2,
      'movement.path.mp': 3,
      'movement.handoff.committed.turning': 0,
      'movement.handoff.committed.hexes_moved': 1,
      'movement.handoff.committed.mp': 3,
    });
  });

  it('honors strict < normalTurningCost tie boundary after standing and rejects lateral pricing for non-qualifying chassis/modes/geometries', () => {
    const grid = createHexGrid({ radius: 10 });
    const path: readonly IHexCoordinate[] = [START, NE1];

    // 1. Hull-down ordinary QuadMek (no MA): normalTurningCost = 0 + 1 = 1;
    //    lateral surcharge = 1 -> 1 < 1 is false -> normal turning wins (2 exit + 1 entry + 1 final turn = 4 MP).
    const quadCap: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      mekLegProfile: 'quad',
    };
    let hdSession = createMovementSession(
      { unitType: UnitType.BATTLEMECH, isQuad: true },
      ['tacops_hull_down'],
    );
    hdSession = applyInteractiveSessionMovement({
      session: hdSession,
      grid,
      movementByUnit: new Map([['u1', quadCap]]),
      unitId: 'u1',
      to: START,
      facing: Facing.North,
      movementType: MovementType.Walk,
      hullDownEntryAttempt: true,
    });
    hdSession = advanceToNextTurnMovement(hdSession, grid, quadCap);
    const hdQuad = hdSession.currentState.units.u1;
    expect(hdQuad.hullDown).toBe(true);
    const hdExitCost = getHullDownExitCost(hdQuad, quadCap, MovementType.Walk);
    expect(hdExitCost).toBe(2);
    const hdContext = movementCostContextForCapability(
      MovementType.Walk,
      quadCap,
      { lateralShiftUnit: lateralShiftUnitContextForUnit(hdQuad, quadCap) },
    );
    const hdAudit = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      context: hdContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      turnRules: groundTurnRulesForUnit(hdQuad, quadCap),
      startsAfterStanding: true,
      reserved: { standing: hdExitCost, total: hdExitCost },
      observations: {
        commitValidation: validateCommittedMovement({
          grid,
          unit: hdQuad,
          to: NE1,
          facing: Facing.North,
          movementType: MovementType.Walk,
          capability: quadCap,
          path,
        }),
        committed: commitAndObserve({
          session: hdSession,
          grid,
          capability: quadCap,
          to: NE1,
          facing: Facing.North,
          movementType: MovementType.Walk,
          path,
        }),
      },
    });
    expectZeroFindings(hdAudit);
    expect(hdAudit.totals.lateralSurchargeMp).toBeUndefined();
    expect(
      hdAudit.stages.some(
        (stage) => stage.id === 'movement.path.lateral_surcharge',
      ),
    ).toBe(false);
    expectExactStages(hdAudit, {
      'movement.step.1.turn': 0,
      'movement.path.turning.final_facing': 1,
      'movement.path.turning.total': 1,
      'movement.path.reserved': 2,
      'movement.path.mp': 4,
      'movement.handoff.commit_validation.mp': 4,
      'movement.handoff.committed.mp': 4,
    });

    // 2. Ordinary BipedMek (no MA): must NOT use lateral pricing (expected 3 MP);
    //    an erroneously low 2 MP committed payload is caught (-1).
    const bipedSession = createMovementSession({
      unitType: UnitType.BATTLEMECH,
    });
    const biped = bipedSession.currentState.units.u1;
    const bipedCap: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };
    const bipedContext = movementCostContextForCapability(
      MovementType.Walk,
      bipedCap,
      { lateralShiftUnit: lateralShiftUnitContextForUnit(biped, bipedCap) },
    );
    const bipedExact = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      context: bipedContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      turnRules: groundTurnRulesForUnit(biped, bipedCap),
      reserved: 0,
      observations: {
        commitValidation: validateCommittedMovement({
          grid,
          unit: biped,
          to: NE1,
          facing: Facing.North,
          movementType: MovementType.Walk,
          capability: bipedCap,
          path,
        }),
        committed: commitAndObserve({
          session: bipedSession,
          grid,
          capability: bipedCap,
          to: NE1,
          facing: Facing.North,
          movementType: MovementType.Walk,
          path,
        }),
      },
    });
    expectZeroFindings(bipedExact);
    expect(bipedExact.totals.totalMp).toBe(3);
    expect(bipedExact.totals.lateralSurchargeMp).toBeUndefined();

    const bipedUndercharge = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      context: bipedContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
      observations: { committed: { valid: true, mpUsed: 2 } },
    });
    expect(bipedUndercharge.earliestFinding).toMatchObject({
      id: 'movement.handoff.committed.mp',
      status: 'different',
      expected: 3,
      actual: 2,
      rawDelta: -1,
    });

    // 3. Damaged TripodMek (even with MA): `MovePath.java:290` blocks lateral shift -> expected 3 MP.
    let damagedTripodSession = createMovementSession({
      unitType: UnitType.BATTLEMECH,
      isTripod: true,
      abilities: ['maneuvering_ace'],
    });
    damagedTripodSession = appendEvent(
      damagedTripodSession,
      createDamageAppliedEvent({
        gameId: damagedTripodSession.id,
        sequence: damagedTripodSession.events.length,
        turn: damagedTripodSession.currentState.turn,
        unitId: 'u1',
        location: 'center_leg',
        damage: 40,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      }),
    );
    const damagedTripod = damagedTripodSession.currentState.units.u1;
    const damagedTripodCap: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
    };
    const damagedTripodContext = movementCostContextForCapability(
      MovementType.Walk,
      damagedTripodCap,
      {
        pilotAbilities: damagedTripod.abilities,
        lateralShiftUnit: lateralShiftUnitContextForUnit(
          damagedTripod,
          damagedTripodCap,
        ),
      },
    );
    const damagedTripodAudit = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      context: damagedTripodContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      turnRules: groundTurnRulesForUnit(damagedTripod, damagedTripodCap),
      reserved: 0,
      observations: {},
    });
    expectZeroFindings(damagedTripodAudit);
    expect(damagedTripodAudit.totals.totalMp).toBe(3);
    expect(damagedTripodAudit.totals.lateralSurchargeMp).toBeUndefined();
    // The lost leg leaves 1 MP (`TripodMek.java:182-194`), so the commit refuses
    // the step: for its turns, where an intact tripod pays for a lateral shift.
    const damagedTripodStep = {
      grid,
      to: NE1,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: damagedTripodCap,
      path,
    };
    expect(
      validateCommittedMovement({ ...damagedTripodStep, unit: damagedTripod }),
    ).toMatchObject({
      valid: false,
      reason: 'InsufficientMP',
      details: expect.stringContaining('including turning +1'),
    });
    expect(
      commitAndObserve({ ...damagedTripodStep, session: damagedTripodSession })
        ?.valid,
    ).toBe(false);

    // 4. QuadVee in vehicle mode and QuadVee converting (`MovePath.java:275-277`)
    //    and tracked vehicle with MA: must NOT use lateral pricing.
    const veeModeAudit = auditMovementCalculation({
      grid,
      path,
      movementType: 'tracked',
      context: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
        lateralShiftUnit: {
          unitType: 'QuadVee',
          isQuad: true,
          isQuadVeeVehicleMode: true,
        },
      },
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
      observations: { committed: { valid: true, mpUsed: 2 } },
    });
    expect(veeModeAudit.earliestFinding).toMatchObject({
      id: 'movement.handoff.committed.mp',
      status: 'different',
      expected: 3,
      actual: 2,
      rawDelta: -1,
    });

    const convertingAudit = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      context: {
        declaredMovementType: MovementType.Walk,
        lateralShiftUnit: {
          unitType: 'QuadVee',
          isQuad: true,
          isQuadVeeConverting: true,
        },
      },
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: { conversion: 2, total: 2 },
      observations: { committed: { valid: true, mpUsed: 4 } },
    });
    expect(convertingAudit.earliestFinding).toMatchObject({
      id: 'movement.handoff.committed.mp',
      status: 'different',
      expected: 5,
      actual: 4,
      rawDelta: -1,
    });

    const trackedMaAudit = auditMovementCalculation({
      grid,
      path,
      movementType: 'tracked',
      context: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
      },
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
      observations: { committed: { valid: true, mpUsed: 2 } },
    });
    expect(trackedMaAudit.earliestFinding).toMatchObject({
      id: 'movement.handoff.committed.mp',
      status: 'different',
      expected: 3,
      actual: 2,
      rawDelta: -1,
    });

    // 5. Backward lateral (`SE1` from North) and non-preserving facing (`toFacing: Northeast`)
    //    and arrival-only (`toFacing: undefined`) do NOT apply lateral pricing.
    const quadContext = movementCostContextForCapability(
      MovementType.Walk,
      quadCap,
      { lateralShiftUnit: { unitType: UnitType.BATTLEMECH, isQuad: true } },
    );
    const backwardAudit = auditMovementCalculation({
      grid,
      path: [START, SE1],
      movementType: 'walk',
      context: quadContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
    });
    expect(backwardAudit.totals.totalMp).toBe(5);
    expect(backwardAudit.totals.lateralSurchargeMp).toBeUndefined();

    const turnIntoNeAudit = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      context: quadContext,
      fromFacing: Facing.North,
      toFacing: Facing.Northeast,
      reserved: 0,
    });
    expect(turnIntoNeAudit.totals.totalMp).toBe(2);
    expect(turnIntoNeAudit.totals.totalTurningMp).toBe(1);
    expect(turnIntoNeAudit.totals.lateralSurchargeMp).toBeUndefined();

    const arrivalOnlyAudit = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      context: quadContext,
      fromFacing: Facing.North,
      reserved: 0,
    });
    expect(arrivalOnlyAudit.totals.totalMp).toBe(2);
    expect(arrivalOnlyAudit.totals.totalTurningMp).toBe(1);
    expect(arrivalOnlyAudit.totals.lateralSurchargeMp).toBeUndefined();
  });

  it('preserves real off-by-one detection (+1/-1), blocked terrain reporting, turning mismatch detection, and unsuppressed G1 preview drift on valid lateral shifts', () => {
    const grid = createHexGrid({ radius: 10 });
    const path: readonly IHexCoordinate[] = [START, NE1];
    const quadContext = {
      declaredMovementType: MovementType.Walk,
      lateralShiftUnit: { unitType: UnitType.BATTLEMECH, isQuad: true },
    };

    // 1. Ordinary QuadMek (expected 2 MP): +1 overcharge (3 MP) and -1 undercharge (1 MP).
    const overcharge = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      context: quadContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
      observations: { committed: { valid: true, mpUsed: 3 } },
    });
    expect(overcharge.earliestHandoff).toBe('committed');
    expect(overcharge.earliestFinding).toMatchObject({
      id: 'movement.handoff.committed.mp',
      status: 'different',
      expected: 2,
      actual: 3,
      rawDelta: 1,
    });

    const undercharge = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      context: quadContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
      observations: { committed: { valid: true, mpUsed: 1 } },
    });
    expect(undercharge.earliestHandoff).toBe('committed');
    expect(undercharge.earliestFinding).toMatchObject({
      id: 'movement.handoff.committed.mp',
      status: 'different',
      expected: 2,
      actual: 1,
      rawDelta: -1,
    });

    // 2. Non-zero turningMpCost on committed lateral shift and injected step turningCost.
    const turningDrift = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      context: quadContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
      observations: {
        committed: { valid: true, mpUsed: 2, turningMpCost: 1 },
      },
    });
    expect(turningDrift.earliestFinding).toMatchObject({
      id: 'movement.handoff.committed.turning',
      status: 'different',
      expected: 0,
      actual: 1,
      rawDelta: 1,
    });

    const stepTurnDrift = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      context: quadContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
      observations: {
        steps: [{ turningCost: 1 }],
      },
    });
    expect(stepTurnDrift.earliestHandoff).toBe('step');
    expect(stepTurnDrift.earliestFinding).toMatchObject({
      id: 'movement.step.1.turn',
      status: 'different',
      expected: 0,
      actual: 1,
      rawDelta: 1,
    });

    // 3. Impassable terrain (+3 elevation cliff) on a legal lateral geometry still flags blocked step.
    const cliffGrid = setHex(createHexGrid({ radius: 10 }), NE1, '', 3);
    const cliffAudit = auditMovementCalculation({
      grid: cliffGrid,
      path,
      movementType: 'walk',
      context: quadContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
    });
    expect(cliffAudit.earliestHandoff).toBe('step');
    expect(cliffAudit.earliestFinding).toMatchObject({
      id: 'movement.step.1.subtotal',
      status: 'invalid',
    });
    expect(cliffAudit.totals.totalMp).toBeNull();

    // 4. Injected preview +1 drift on an MA QuadMek lateral shift (independent of live
    //    `routeLeg` state) is caught at `movement.handoff.preview.mp` without suppression,
    //    while real `routeLeg` passes cleanly when it prices the lateral shift at 1 MP.
    const maQuadCap: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 0,
      mekLegProfile: 'quad',
    };
    const maQuadContext = movementCostContextForCapability(
      MovementType.Walk,
      maQuadCap,
      {
        pilotAbilities: ['maneuvering_ace'],
        lateralShiftUnit: { unitType: UnitType.BATTLEMECH, isQuad: true },
      },
    );
    const previewDriftAudit = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      context: maQuadContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
      observations: {
        preview: observeRouteLeg({
          from: { hex: START, facingChange: 0 },
          to: { hex: NE1, facingChange: 0 },
          path: [NE1],
          mpCost: 2,
        }),
      },
    });
    expect(previewDriftAudit.earliestHandoff).toBe('preview');
    expect(previewDriftAudit.earliestFinding).toMatchObject({
      id: 'movement.handoff.preview.mp',
      status: 'different',
      expected: 1,
      actual: 2,
      rawDelta: 1,
    });

    const liveLeg = routeLeg({
      unitId: 'u1',
      grid,
      from: { hex: START, facing: Facing.North },
      to: NE1,
      mode: MovementType.Walk,
      capability: maQuadCap,
      currentHeat: 0,
      consumedMp: 0,
      startsMove: true,
      movementContext: maQuadContext,
    });
    if (liveLeg?.mpCost === 1) {
      const livePreviewAudit = auditMovementCalculation({
        grid,
        path,
        movementType: 'walk',
        context: maQuadContext,
        fromFacing: Facing.North,
        toFacing: Facing.North,
        reserved: 0,
        observations: {
          preview: observeRouteLeg(liveLeg),
        },
      });
      expectZeroFindings(livePreviewAudit);
    }
  });

  it('supports optional capability input, never guesses unobserved toFacing: null, blocks step-2 Run water, and detects opposite-sign lateral cancellations', () => {
    const grid = createHexGrid({ radius: 10 });
    const path: readonly IHexCoordinate[] = [START, NE1];

    // 1. Optional `capability` carries `mekLegProfile: 'quad'` without `context.lateralShiftUnit`.
    const capOnlyQuad = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      capability: { walkMP: 4, runMP: 6, jumpMP: 0, mekLegProfile: 'quad' },
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
      observations: { committed: { valid: true, mpUsed: 2 } },
    });
    expectZeroFindings(capOnlyQuad);
    expect(capOnlyQuad.steps[0].lateralSurchargeMp).toBe(1);
    expect(capOnlyQuad.totals.lateralSurchargeMp).toBe(1);
    expect(capOnlyQuad.totals.totalMp).toBe(2);

    // 2. Optional `capability` with `turnsAreFree: true` (Infantry/BA, `Infantry.java:751-755`)
    //    never activates lateral surcharge even with Maneuvering Ace; free turns yield 1 MP total.
    const freeTurnUnit = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      capability: {
        walkMP: 3,
        runMP: 3,
        jumpMP: 0,
        turnsAreFree: true,
        movementTerrainProfile: 'infantry',
      },
      context: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
      },
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
      observations: { committed: { valid: true, mpUsed: 1 } },
    });
    expectZeroFindings(freeTurnUnit);
    expect(freeTurnUnit.totals.lateralSurchargeMp).toBeUndefined();
    expect(freeTurnUnit.totals.totalTurningMp).toBe(0);
    expect(freeTurnUnit.totals.totalMp).toBe(1);

    // 3. Unobserved declared final facing (`toFacing: null`) never guesses lateral shift.
    const unobservedFinal = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      capability: { walkMP: 4, runMP: 6, jumpMP: 0, mekLegProfile: 'quad' },
      fromFacing: Facing.North,
      toFacing: null,
      reserved: 0,
    });
    expect(unobservedFinal.totals.lateralSurchargeMp).toBeUndefined();
    expect(unobservedFinal.earliestFinding).toMatchObject({
      id: 'movement.path.turning.final_facing',
      status: 'missing',
    });

    // 4. `startsMove: false` Run step-2 Depth-1 water (`MoveStep.java:4091-4103`, `!isFirstStep()`)
    //    still flags blocked step on a lateral geometry.
    const waterGrid = setHex(createHexGrid({ radius: 10 }), NE1, WATER_1, 0);
    const step2RunWater = auditMovementCalculation({
      grid: waterGrid,
      path,
      movementType: 'run',
      startsMove: false,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0, mekLegProfile: 'quad' },
      context: {
        declaredMovementType: MovementType.Run,
        lateralShiftUnit: { unitType: UnitType.BATTLEMECH, isQuad: true },
      },
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
    });
    expect(step2RunWater.earliestHandoff).toBe('step');
    expect(step2RunWater.earliestFinding).toMatchObject({
      id: 'movement.step.1.subtotal',
      status: 'invalid',
    });
    expect(step2RunWater.totals.totalMp).toBeNull();

    // 5. Opposite-sign cancellation (+1 observed entry, -1 observed turn) hiding behind exact committed MP = 2.
    const cancellationAudit = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      capability: { walkMP: 4, runMP: 6, jumpMP: 0, mekLegProfile: 'quad' },
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
      observations: {
        steps: [{ mpCost: 2, turningCost: -1 }],
        committed: { valid: true, mpUsed: 2 },
      },
    });
    expect(cancellationAudit.earliestHandoff).toBe('step');
    expect(cancellationAudit.cancellations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          aggregateStageId: 'movement.handoff.committed.mp',
          earliestStageId: 'movement.step.1.observed',
          stageIds: ['movement.step.1.observed', 'movement.step.1.turn'],
          netDelta: 0,
          grossDelta: 2,
        }),
      ]),
    );
  });
});
