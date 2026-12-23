/**
 * Injected-divergence detector tests for the read-only movement calculation
 * audit. Exercises every handoff (`step`, `path`, `search`, `reachable`,
 * `preview`, `validation`, `commit_validation`, `committed`), earliest-handoff
 * precedence, opposite-sign cancellations, and invalid/missing observations
 * without relying on live production defects.
 *
 * Parity citations verified against pinned MegaMek
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587` (`goalPins.megamek`,
 * `config/reference-policy/derivation.json`), under
 * `megamek/src/megamek/common/`:
 * - Base + terrain + elevation entry: `moves/MoveStep.java:3293,3405-3577`,
 *   `Hex.java:677-683`, `units/Terrain.java:443-444,554-563`.
 * - Run first-step water entry (`!isFirstStep()`): `moves/MoveStep.java:4091-4103`.
 * - Jump distance & 0 MP turning: `moves/MoveStep.java:757-760`,
 *   `moves/TurnStep.java:77`.
 * - Stand-up reserve & `hasJustStood`: `moves/GetUpStep.java:62-63`,
 *   `moves/TurnStep.java:77-78`, `moves/MoveStep.java:575`.
 * - Tripod consecutive turns: `moves/TurnStep.java:92-96`,
 *   `units/Mek.java:1397-1404`.
 */
import { describe, expect, it } from '@jest/globals';

import {
  auditMovementCalculation,
  observeMovementDeclaredPayload,
  observeMovementInvalidPayload,
  observeRouteLeg,
  observeTurnAwareSearchRoute,
} from '../calculationAudit';
import { movementCostContextForCapability } from '../calculations';
import { groundTurnRulesForUnit } from '../groundTurnRules';
import {
  Facing,
  MovementType,
  TerrainType,
  createHexGrid,
  deriveMovementRangeHexForDestination,
  makeUnitAtOrigin,
  setHex,
  terrainStringFromFeatures,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
} from './reachable.test-helpers';

const START: IHexCoordinate = { q: -2, r: 5 };
const offset = (dq: number, dr: number): IHexCoordinate => ({
  q: START.q + dq,
  r: START.r + dr,
});
const N = (n: number): IHexCoordinate => offset(0, -n);
const S = (n: number): IHexCoordinate => offset(0, n);
const SE = (n: number): IHexCoordinate => offset(n, 0);

const LIGHT_WOODS = terrainStringFromFeatures([
  { type: TerrainType.LightWoods, level: 1 },
]);
const ROUGH = terrainStringFromFeatures([
  { type: TerrainType.Rough, level: 1 },
]);
const WATER_1 = terrainStringFromFeatures([
  { type: TerrainType.Water, level: 1 },
]);

const ROUTE_S: readonly IHexCoordinate[] = [START, S(1), S(2)];
const ROUTE_E: readonly IHexCoordinate[] = [START, SE(1), offset(1, 1), S(2)];

function twoCorridorGrid(): IHexGrid {
  let grid = createHexGrid({ radius: 10 });
  for (const hex of grid.hexes.values()) {
    grid = setHex(grid, hex.coord, '', 5);
  }
  grid = setHex(grid, START, '', 0);
  grid = setHex(grid, S(2), '', 0);
  grid = setHex(grid, S(1), '', 1);
  grid = setHex(grid, SE(1), '', 0);
  grid = setHex(grid, offset(1, 1), '', 0);
  return grid;
}

describe('movement calculation audit detectors (injected handoff divergences)', () => {
  it('detects injected search, reachable, and preview divergences including missing legs, ground detours, and jump turning overcharges', () => {
    const grid = twoCorridorGrid();
    const capability: IMovementCapability = { walkMP: 6, runMP: 9, jumpMP: 6 };
    const tripod = {
      ...makeUnitAtOrigin(),
      id: 'tripod',
      position: START,
      facing: Facing.North,
      isTripod: true,
    };
    const walkContext = movementCostContextForCapability(
      MovementType.Walk,
      capability,
    );
    const turnRules = groundTurnRulesForUnit(tripod, capability);
    const reachable = deriveMovementRangeHexForDestination(
      tripod,
      MovementType.Walk,
      grid,
      capability,
      S(2),
    );

    // 1. Search handoff: divergent MP + path mismatch, and missing search route.
    const divergentSearchAudit = auditMovementCalculation({
      grid,
      path: ROUTE_S,
      movementType: 'walk',
      context: walkContext,
      fromFacing: Facing.North,
      toFacing: Facing.South,
      turnRules,
      reserved: 0,
      observations: {
        search: observeTurnAwareSearchRoute(
          { path: ROUTE_E, mpCost: 6 },
          { includesFinalFacing: true },
        ),
      },
    });
    expect(divergentSearchAudit.earliestHandoff).toBe('search');
    expect(divergentSearchAudit.earliestFinding).toMatchObject({
      id: 'movement.handoff.search.steps',
      status: 'different',
      expected: 2,
      actual: 3,
      rawDelta: 1,
    });
    expect(
      divergentSearchAudit.stages.find(
        (stage) => stage.id === 'movement.handoff.search.path_mismatch',
      ),
    ).toMatchObject({ status: 'different', expected: 0, actual: 3 });
    expect(
      divergentSearchAudit.stages.find(
        (stage) => stage.id === 'movement.handoff.search.mp',
      ),
    ).toMatchObject({
      status: 'different',
      expected: 5,
      actual: 6,
      rawDelta: 1,
    });

    const missingSearchAudit = auditMovementCalculation({
      grid,
      path: ROUTE_S,
      movementType: 'walk',
      context: walkContext,
      fromFacing: Facing.North,
      toFacing: Facing.South,
      turnRules,
      reserved: 0,
      observations: {
        search: observeTurnAwareSearchRoute(null, {
          includesFinalFacing: true,
        }),
      },
    });
    expect(missingSearchAudit.earliestHandoff).toBe('search');
    expect(missingSearchAudit.earliestFinding).toMatchObject({
      id: 'movement.handoff.search.mp',
      status: 'missing',
      expected: 5,
      actual: null,
    });

    // 2. Reachable handoff: null projection and unobserved posture reserve (never guessed).
    const missingReachableAudit = auditMovementCalculation({
      grid,
      path: ROUTE_S,
      movementType: 'walk',
      context: walkContext,
      fromFacing: Facing.North,
      toFacing: Facing.South,
      turnRules,
      reserved: 0,
      observations: { reachable: null },
    });
    expect(missingReachableAudit.earliestHandoff).toBe('reachable');
    expect(missingReachableAudit.earliestFinding).toMatchObject({
      id: 'movement.handoff.reachable.mp',
      status: 'missing',
      expected: 5,
      actual: null,
    });

    const unprovidedReserveAudit = auditMovementCalculation({
      grid,
      path: ROUTE_S,
      movementType: 'walk',
      context: walkContext,
      fromFacing: Facing.North,
      toFacing: Facing.South,
      turnRules,
      observations: {
        reachable: {
          ...reachable!,
          standUpCost: 2,
          mpCost: 7,
        },
      },
    });
    expect(unprovidedReserveAudit.earliestHandoff).toBe('reachable');
    expect(unprovidedReserveAudit.earliestFinding).toMatchObject({
      id: 'movement.handoff.reachable.reserved',
      status: 'missing',
      expected: null,
      actual: 2,
    });

    // 3. Preview handoff: missing leg (detour-dropped), ground detour (+1 MP + path mismatch),
    //    turning mismatch, and Jump ground-turn overcharge (+3 MP, TurnStep.java:77).
    const hillWoodsGrid = setHex(
      setHex(createHexGrid({ radius: 10 }), N(1), LIGHT_WOODS, 1),
      N(2),
      ROUGH,
      2,
    );
    const missingPreviewAudit = auditMovementCalculation({
      grid: hillWoodsGrid,
      path: [START, N(1), N(2)],
      movementType: 'walk',
      context: walkContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
      observations: {
        preview: observeRouteLeg(null),
      },
    });
    expect(missingPreviewAudit.earliestHandoff).toBe('preview');
    expect(missingPreviewAudit.earliestFinding).toMatchObject({
      id: 'movement.handoff.preview.mp',
      status: 'missing',
      expected: 6,
      actual: null,
    });

    const groundDetourPreviewAudit = auditMovementCalculation({
      grid,
      path: ROUTE_S,
      movementType: 'walk',
      context: walkContext,
      fromFacing: Facing.North,
      toFacing: Facing.South,
      turnRules,
      reserved: 0,
      observations: {
        preview: {
          ...observeRouteLeg({
            from: { hex: START, facingChange: 0 },
            to: { hex: S(2), facingChange: 0 },
            path: ROUTE_E.slice(1),
            mpCost: 6,
          })!,
          turningCost: 3,
        },
      },
    });
    expect(groundDetourPreviewAudit.earliestHandoff).toBe('preview');
    expect(
      groundDetourPreviewAudit.stages.find(
        (stage) => stage.id === 'movement.handoff.preview.path_mismatch',
      ),
    ).toMatchObject({ status: 'different', expected: 0, actual: 3 });
    expect(
      groundDetourPreviewAudit.stages.find(
        (stage) => stage.id === 'movement.handoff.preview.turning',
      ),
    ).toMatchObject({
      status: 'different',
      expected: 1,
      actual: 3,
      rawDelta: 2,
    });
    expect(
      groundDetourPreviewAudit.stages.find(
        (stage) => stage.id === 'movement.handoff.preview.mp',
      ),
    ).toMatchObject({
      status: 'different',
      expected: 5,
      actual: 6,
      rawDelta: 1,
    });

    const jumpOverchargeAudit = auditMovementCalculation({
      grid: createHexGrid({ radius: 10 }),
      path: [START, S(2)],
      movementType: 'jump',
      context: movementCostContextForCapability(MovementType.Jump, capability),
      fromFacing: Facing.North,
      toFacing: Facing.South,
      reserved: 0,
      observations: {
        preview: observeRouteLeg({
          from: { hex: START, facingChange: 0 },
          to: { hex: S(2), facingChange: 3 },
          path: [S(1), S(2)],
          mpCost: 5,
        }),
      },
    });
    expect(jumpOverchargeAudit.earliestHandoff).toBe('preview');
    expect(jumpOverchargeAudit.earliestFinding).toMatchObject({
      id: 'movement.handoff.preview.mp',
      status: 'different',
      expected: 2,
      actual: 5,
      rawDelta: 3,
    });
  });

  it('detects injected validation, commit_validation, and committed divergences including omitted reserve, Infinity/NaN, validatorDisagreement, and invalid events', () => {
    const clearGrid = createHexGrid({ radius: 10 });
    const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };
    const walkContext = movementCostContextForCapability(
      MovementType.Walk,
      capability,
    );

    // 1. Validation handoff: omitted 2 MP stand-up reserve (-2 delta).
    const omittedReserveAudit = auditMovementCalculation({
      grid: clearGrid,
      path: ROUTE_S,
      movementType: 'walk',
      context: walkContext,
      fromFacing: Facing.North,
      toFacing: Facing.South,
      startsAfterStanding: true,
      reserved: { standing: 2, total: 2 },
      observations: {
        validation: { valid: true, mpCost: 2, groundPathMpCost: 2 },
      },
    });
    expect(omittedReserveAudit.earliestHandoff).toBe('validation');
    expect(
      omittedReserveAudit.stages.find(
        (stage) => stage.id === 'movement.handoff.validation.ground_path_mp',
      )?.status,
    ).toBe('exact');
    expect(omittedReserveAudit.earliestFinding).toMatchObject({
      id: 'movement.handoff.validation.mp',
      status: 'different',
      expected: 4,
      actual: 2,
      rawDelta: -2,
    });

    // 2. Validation handoff: non-finite Infinity (dropped isFirstStep on Run water) and NaN.
    const waterGrid = setHex(createHexGrid({ radius: 10 }), N(1), WATER_1);
    const runContext = movementCostContextForCapability(
      MovementType.Run,
      capability,
    );
    const infinityValidationAudit = auditMovementCalculation({
      grid: waterGrid,
      path: [START, N(1)],
      movementType: 'run',
      context: runContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
      observations: {
        validation: {
          valid: false,
          mpCost: Infinity,
          groundPathMpCost: Infinity,
          error: 'Simulated dropped isFirstStep',
        },
        commitValidation: {
          valid: true,
          path: [START, N(1)],
          mpCost: 2,
          heatGenerated: 2,
          validatorDisagreement: 'Simulated validator disagreement',
        },
      },
    });
    expect(infinityValidationAudit.earliestHandoff).toBe('validation');
    expect(infinityValidationAudit.earliestFinding).toMatchObject({
      id: 'movement.handoff.validation.ground_path_mp',
      status: 'invalid',
    });
    expect(
      infinityValidationAudit.stages.find(
        (stage) => stage.id === 'movement.handoff.validation.mp',
      )?.status,
    ).toBe('invalid');
    expect(
      infinityValidationAudit.stages.find(
        (stage) =>
          stage.id ===
          'movement.handoff.commit_validation.validator_disagreement',
      ),
    ).toMatchObject({ status: 'different', expected: 0, actual: 1 });
    expect(
      infinityValidationAudit.unsupportedOrMissingStages.map((s) => s.id),
    ).toEqual(
      expect.arrayContaining([
        'movement.handoff.validation.ground_path_mp',
        'movement.handoff.validation.mp',
      ]),
    );

    const nanValidationAudit = auditMovementCalculation({
      grid: clearGrid,
      path: [START, N(1)],
      movementType: 'walk',
      context: walkContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
      observations: {
        validation: { valid: true, mpCost: Number.NaN },
      },
    });
    expect(nanValidationAudit.earliestHandoff).toBe('validation');
    expect(nanValidationAudit.earliestFinding).toMatchObject({
      id: 'movement.handoff.validation.mp',
      status: 'invalid',
    });

    // 3. Commit validation handoff: rejected commit (+1 MP) and missing commit validation.
    const corridorGrid = twoCorridorGrid();
    const rejectedCommitAudit = auditMovementCalculation({
      grid: corridorGrid,
      path: ROUTE_S,
      movementType: 'walk',
      context: walkContext,
      fromFacing: Facing.North,
      toFacing: Facing.South,
      reserved: 0,
      observations: {
        commitValidation: {
          valid: false,
          reason: 'InsufficientMP',
          details: 'Simulated arrival-only ROUTE_E rejection',
          mpCost: 8,
          heatGenerated: 0,
        },
        committed: observeMovementInvalidPayload({
          unitId: 'u1',
          from: START,
          to: S(2),
          facing: Facing.South,
          movementType: MovementType.Walk,
          reason: 'InsufficientMP',
          details: 'Simulated rejection',
          mpCost: 8,
        }),
      },
    });
    expect(rejectedCommitAudit.earliestHandoff).toBe('commit_validation');
    expect(rejectedCommitAudit.earliestFinding).toMatchObject({
      id: 'movement.handoff.commit_validation.mp',
      status: 'different',
      expected: 7,
      actual: 8,
      rawDelta: 1,
    });
    expect(
      rejectedCommitAudit.stages.find(
        (stage) => stage.id === 'movement.handoff.committed.mp',
      ),
    ).toMatchObject({
      status: 'different',
      expected: 7,
      actual: 8,
      rawDelta: 1,
    });

    // 4. Committed handoff: divergent mpUsed, hexesMoved, turningMpCost, and missing event.
    const divergentCommittedAudit = auditMovementCalculation({
      grid: corridorGrid,
      path: ROUTE_S,
      movementType: 'walk',
      context: walkContext,
      fromFacing: Facing.North,
      toFacing: Facing.South,
      reserved: 0,
      observations: {
        committed: observeMovementDeclaredPayload({
          unitId: 'u1',
          from: START,
          to: S(2),
          facing: Facing.South,
          movementType: MovementType.Walk,
          mpUsed: 8,
          heatGenerated: 1,
          path: ROUTE_S,
          hexesMoved: 3,
          turningMpCost: 4,
        }),
      },
    });
    expect(divergentCommittedAudit.earliestHandoff).toBe('committed');
    expect(divergentCommittedAudit.earliestFinding).toMatchObject({
      id: 'movement.handoff.committed.hexes_moved',
      status: 'different',
      expected: 2,
      actual: 3,
      rawDelta: 1,
    });
    expect(
      divergentCommittedAudit.stages.find(
        (stage) => stage.id === 'movement.handoff.committed.turning',
      ),
    ).toMatchObject({
      status: 'different',
      expected: 3,
      actual: 4,
      rawDelta: 1,
    });
    expect(
      divergentCommittedAudit.stages.find(
        (stage) => stage.id === 'movement.handoff.committed.mp',
      ),
    ).toMatchObject({
      status: 'different',
      expected: 7,
      actual: 8,
      rawDelta: 1,
    });

    const missingCommittedAudit = auditMovementCalculation({
      grid: clearGrid,
      path: [START, N(1)],
      movementType: 'walk',
      context: walkContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
      observations: {
        validation: null,
        commitValidation: null,
        committed: observeMovementInvalidPayload({
          unitId: 'u1',
          from: START,
          to: N(1),
          facing: Facing.North,
          movementType: MovementType.Walk,
          reason: 'DestinationOutOfBounds',
          details: 'No mpCost supplied',
        }),
      },
    });
    expect(missingCommittedAudit.earliestHandoff).toBe('validation');
    expect(
      missingCommittedAudit.unsupportedOrMissingStages.map((s) => s.id),
    ).toEqual(
      expect.arrayContaining([
        'movement.handoff.validation.mp',
        'movement.handoff.commit_validation.mp',
        'movement.handoff.committed.mp',
      ]),
    );
  });

  it('classifies earliest handoff in pipeline order when multiple downstream handoffs diverge simultaneously', () => {
    const grid = createHexGrid({ radius: 10 });
    const path: readonly IHexCoordinate[] = [START, N(1), N(2)];
    const baseInput = {
      grid,
      path,
      movementType: 'walk' as const,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
    };

    const previewFirst = auditMovementCalculation({
      ...baseInput,
      observations: {
        preview: {
          mpCost: 3,
          includesFinalFacing: false,
          includesReserved: false,
        },
        validation: { valid: true, mpCost: 3 },
        commitValidation: {
          valid: true,
          path,
          mpCost: 3,
          heatGenerated: 1,
        },
        committed: { valid: true, mpUsed: 3 },
      },
    });
    expect(previewFirst.earliestHandoff).toBe('preview');
    expect(previewFirst.summary.findings).toBe(4);

    const validationFirst = auditMovementCalculation({
      ...baseInput,
      observations: {
        preview: {
          mpCost: 2,
          includesFinalFacing: false,
          includesReserved: false,
        },
        validation: { valid: true, mpCost: 3 },
        commitValidation: {
          valid: true,
          path,
          mpCost: 3,
          heatGenerated: 1,
        },
        committed: { valid: true, mpUsed: 3 },
      },
    });
    expect(validationFirst.earliestHandoff).toBe('validation');
    expect(validationFirst.summary.findings).toBe(3);

    const commitValidationFirst = auditMovementCalculation({
      ...baseInput,
      observations: {
        preview: {
          mpCost: 2,
          includesFinalFacing: false,
          includesReserved: false,
        },
        validation: { valid: true, mpCost: 2 },
        commitValidation: {
          valid: true,
          path,
          mpCost: 3,
          heatGenerated: 1,
        },
        committed: { valid: true, mpUsed: 3 },
      },
    });
    expect(commitValidationFirst.earliestHandoff).toBe('commit_validation');
    expect(commitValidationFirst.summary.findings).toBe(2);

    const committedOnly = auditMovementCalculation({
      ...baseInput,
      observations: {
        preview: {
          mpCost: 2,
          includesFinalFacing: false,
          includesReserved: false,
        },
        validation: { valid: true, mpCost: 2 },
        commitValidation: {
          valid: true,
          path,
          mpCost: 2,
          heatGenerated: 1,
        },
        committed: { valid: true, mpUsed: 3 },
      },
    });
    expect(committedOnly.earliestHandoff).toBe('committed');
    expect(committedOnly.summary.findings).toBe(1);
  });

  it('detects step-component, multi-step, partial non-zero cancellations, and invalid/missing jump or reserved data', () => {
    let grid = createHexGrid({ radius: 10 });
    grid = setHex(grid, N(1), LIGHT_WOODS, 0);
    grid = setHex(grid, N(2), '', 1);
    const path: readonly IHexCoordinate[] = [START, N(1), N(2)];

    // 1. Step-component cancellation (+1 base, -1 terrain hiding behind exact step.1.observed = 2).
    const stepComponentCancellation = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
      observations: {
        steps: [{ baseCost: 2, terrainCost: 0, mpCost: 2 }, { mpCost: 2 }],
      },
    });
    expect(stepComponentCancellation.earliestHandoff).toBe('step');
    expect(stepComponentCancellation.cancellations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          aggregateStageId: 'movement.step.1.observed',
          earliestStageId: 'movement.step.1.base',
          stageIds: ['movement.step.1.base', 'movement.step.1.terrain'],
          netDelta: 0,
          grossDelta: 2,
        }),
      ]),
    );

    // 2. Partial non-zero cancellation (+2 on step 1, -1 on step 2 -> netDelta +1, grossDelta 3).
    const partialCancellation = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
      observations: {
        steps: [{ mpCost: 4 }, { mpCost: 1 }],
        validation: { valid: true, mpCost: 5 },
      },
    });
    expect(partialCancellation.cancellations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          aggregateStageId: 'movement.handoff.validation.mp',
          earliestStageId: 'movement.step.1.observed',
          stageIds: ['movement.step.1.observed', 'movement.step.2.observed'],
          netDelta: 1,
          grossDelta: 3,
        }),
      ]),
    );

    // 3. Jump with injected ground step observations flags unsupported step stage.
    const jumpUnsupportedSteps = auditMovementCalculation({
      grid,
      path: [START, S(2)],
      movementType: 'jump',
      fromFacing: Facing.North,
      toFacing: Facing.South,
      reserved: 0,
      observations: {
        steps: [{ mpCost: 2 }],
      },
    });
    expect(jumpUnsupportedSteps.earliestHandoff).toBe('step');
    expect(jumpUnsupportedSteps.earliestFinding).toMatchObject({
      id: 'movement.step.1.unsupported',
      status: 'missing',
    });

    // 4. Reserved component mismatch and invalid non-finite reserved value never guess totals.
    const reservedMismatch = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: { standing: 2, conversion: 1, total: 2 },
    });
    expect(reservedMismatch.earliestHandoff).toBe('path');
    expect(reservedMismatch.earliestFinding).toMatchObject({
      id: 'movement.path.reserved',
      status: 'different',
      expected: 3,
      actual: 2,
      rawDelta: -1,
    });
    expect(reservedMismatch.totals.totalMp).toBeNull();

    const invalidReserved = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: Number.NaN,
    });
    expect(invalidReserved.earliestHandoff).toBe('path');
    expect(invalidReserved.earliestFinding).toMatchObject({
      id: 'movement.path.reserved',
      status: 'invalid',
    });

    // 5. Missing declared final facing (`toFacing: null`) preserves exact arrival turning
    //    and flags final_facing/total turning as missing without guessing.
    const missingFinalFacing = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      fromFacing: Facing.North,
      toFacing: null,
      reserved: 0,
    });
    expect(
      missingFinalFacing.stages.find(
        (stage) => stage.id === 'movement.path.turning.arrival',
      ),
    ).toMatchObject({ status: 'exact', expected: 0, actual: 0 });
    expect(missingFinalFacing.earliestFinding).toMatchObject({
      id: 'movement.path.turning.final_facing',
      status: 'missing',
    });
    expect(
      missingFinalFacing.unsupportedOrMissingStages.map((s) => s.id),
    ).toEqual(
      expect.arrayContaining([
        'movement.path.turning.final_facing',
        'movement.path.turning.total',
        'movement.path.mp',
      ]),
    );
  });
});
