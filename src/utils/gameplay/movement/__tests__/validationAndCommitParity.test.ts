/**
 * Focused parity tests for movement validation and commit validation
 * (movement-stage-neon issues 1, 2, and 5):
 *
 * 1. First-step water entry on Run in `validation.ts` (`calculateGroundPathMpCost`,
 *    `prepareGroundPathMpCost`, `validateMovement`, `planMovement`) and
 *    `commitValidation.ts` without `validatorDisagreement`
 *    (MegaMek 48fcb2f64 `moves/MoveStep.java:4091-4103`, `!isFirstStep()`).
 * 2. Explicit `reservedCost?: number` on `IValidateMovementInput` /
 *    `IGetValidDestinationsInput` and `validateCommittedMovement`:
 *    charges posture/conversion/altitude reserves exactly once without
 *    interpreting `startsAfterStanding` as a price or double-charging legacy
 *    callers (MegaMek 48fcb2f64 `moves/GetUpStep.java:62-63`,
 *    `moves/CarefulStandStep.java:63-67`, `moves/TurnStep.java:77-78`,
 *    `moves/MoveStep.java:575`, `moves/MoveStep.java:899`,
 *    `moves/MoveStep.java:3180-3182`).
 * 5. Destination-only `validateCommittedMovement` uses `planMovement`'s
 *    declared-facing ground route when `projection.path` is unaffordable or
 *    strictly more expensive for the declared facing, while preserving
 *    explicit supplied paths, environmental/PSR gates, and stand-in-place
 *    semantics (MegaMek 48fcb2f64 `pathfinder/MovePathFinder.java:55`,
 *    `pathfinder/ShortestPathFinder.java:101`,
 *    `pathfinder/comparators/MovePathMPCostComparator.java:46-48`,
 *    `moves/TurnStep.java:77-79`).
 */
import { describe, expect, it } from '@jest/globals';

import {
  Facing,
  MovementType,
  TerrainType,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IUnitGameState,
} from '@/types/gameplay';

import { movementCostContextForCapability } from '../calculations';
import { groundTurnRulesForUnit } from '../groundTurnRules';
import { getHullDownExitCost } from '../hullDownExit';
import {
  calculateGroundPathMpCost,
  getStandingCost,
  getValidDestinations,
  planMovement,
  prepareGroundPathMpCost,
  validateMovement,
} from '../validation';
import {
  createEnvironmentalConditions,
  createHexGrid,
  deriveMovementRangeHexForDestination,
  makeUnitAtOrigin,
  setHex,
  terrainStringFromFeatures,
  validateCommittedMovement,
} from './reachable.test-helpers';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const N = (n: number): IHexCoordinate => ({ q: 0, r: -n });
const S = (n: number): IHexCoordinate => ({ q: 0, r: n });
const SE = (n: number): IHexCoordinate => ({ q: n, r: 0 });
const NE = (n: number): IHexCoordinate => ({ q: n, r: -n });

const WATER_1 = terrainStringFromFeatures([
  { type: TerrainType.Water, level: 1 },
]);

const ROUTE_S: readonly IHexCoordinate[] = [ORIGIN, S(1), S(2)];
const ROUTE_E: readonly IHexCoordinate[] = [
  ORIGIN,
  SE(1),
  { q: 1, r: 1 },
  S(2),
];

/**
 * Two-corridor grid from ORIGIN facing North to S(2):
 * - ROUTE_S (hill at S(1), elev 1): 4 entry + 3 turns (N->S) = 7 MP arriving S.
 * - ROUTE_E (flat clear arc): 3 entry + 4 turns (N->SE->S->SW) = 7 MP arriving SW,
 *   + 1 turn (SW->S) = 8 MP ending South.
 */
function twoCorridorGrid(): IHexGrid {
  let grid = createHexGrid({ radius: 4 });
  for (const hex of grid.hexes.values()) {
    grid = setHex(grid, hex.coord, '', 5);
  }
  grid = setHex(grid, ORIGIN, '', 0);
  grid = setHex(grid, S(2), '', 0);
  grid = setHex(grid, S(1), '', 1);
  grid = setHex(grid, SE(1), '', 0);
  grid = setHex(grid, { q: 1, r: 1 }, '', 0);
  return grid;
}

describe('Issue 1: first-step water entry on Run in validation.ts and commitValidation.ts', () => {
  const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };

  it('prices first-step Run into Depth 1 water at 2 MP across calculateGroundPathMpCost, prepareGroundPathMpCost, planMovement, and commitValidation without validatorDisagreement', () => {
    const grid = setHex(createHexGrid({ radius: 4 }), N(1), WATER_1);
    const unit = makeUnitAtOrigin();
    const path: readonly IHexCoordinate[] = [ORIGIN, N(1)];
    const context = movementCostContextForCapability(
      MovementType.Run,
      capability,
    );
    const turnRules = groundTurnRulesForUnit(unit, capability);

    expect(
      calculateGroundPathMpCost(
        grid,
        path,
        'run',
        Facing.North,
        Facing.North,
        context,
        { turnRules },
      ),
    ).toBe(2);

    const prepared = prepareGroundPathMpCost(
      grid,
      path,
      'run',
      Facing.North,
      context,
      { turnRules },
    );
    expect(prepared(Facing.North)).toBe(2);
    expect(prepared(Facing.Northeast)).toBe(3);

    const planned = planMovement({
      grid,
      position: {
        unitId: unit.id,
        coord: ORIGIN,
        facing: Facing.North,
        prone: false,
      },
      destination: N(1),
      newFacing: Facing.North,
      movementType: MovementType.Run,
      capability,
      movementContext: context,
      turnRules,
    });
    expect(planned).toMatchObject({
      valid: true,
      mpCost: 2,
      heatGenerated: 2,
      path,
    });

    const commitWithPath = validateCommittedMovement({
      grid,
      unit,
      to: N(1),
      facing: Facing.North,
      movementType: MovementType.Run,
      capability,
      path,
    });
    expect(commitWithPath).toMatchObject({
      valid: true,
      mpCost: 2,
      heatGenerated: 2,
      path,
    });
    expect(
      commitWithPath.valid ? commitWithPath.validatorDisagreement : null,
    ).toBeUndefined();

    const commitDestinationOnly = validateCommittedMovement({
      grid,
      unit,
      to: N(1),
      facing: Facing.North,
      movementType: MovementType.Run,
      capability,
    });
    expect(commitDestinationOnly).toMatchObject({
      valid: true,
      mpCost: 2,
      heatGenerated: 2,
      path,
    });
    expect(
      commitDestinationOnly.valid
        ? commitDestinationOnly.validatorDisagreement
        : null,
    ).toBeUndefined();
  });

  it('continues to block Run water entry on step 2+ (MoveStep.java:4100 !isFirstStep)', () => {
    const grid = setHex(createHexGrid({ radius: 4 }), N(2), WATER_1);
    const unit = makeUnitAtOrigin();
    const intoWaterStep2: readonly IHexCoordinate[] = [ORIGIN, N(1), N(2)];
    const context = movementCostContextForCapability(
      MovementType.Run,
      capability,
    );

    expect(
      calculateGroundPathMpCost(
        grid,
        intoWaterStep2,
        'run',
        Facing.North,
        Facing.North,
        context,
      ),
    ).toBe(Infinity);

    const commit = validateCommittedMovement({
      grid,
      unit,
      to: N(2),
      facing: Facing.North,
      movementType: MovementType.Run,
      capability,
      path: intoWaterStep2,
    });
    expect(commit).toMatchObject({
      valid: false,
      reason: 'TerrainBlocked',
    });
  });

  it('reports elevation block rather than water block on a 1-hex Run into elevated Depth 1 water', () => {
    // Wall every neighbor except N(1) so findPath has no detour; N(1) is Depth 1 water at elev 3.
    let grid = createHexGrid({ radius: 3 });
    for (const hex of grid.hexes.values()) {
      grid = setHex(grid, hex.coord, '', 5);
    }
    grid = setHex(grid, ORIGIN, '', 0);
    grid = setHex(grid, N(1), WATER_1, 3);
    const context = movementCostContextForCapability(
      MovementType.Run,
      capability,
    );

    const validation = validateMovement({
      grid,
      position: {
        unitId: 'u1',
        coord: ORIGIN,
        facing: Facing.North,
        prone: false,
      },
      destination: N(1),
      newFacing: Facing.North,
      movementType: MovementType.Run,
      capability,
      movementContext: context,
    });
    expect(validation.valid).toBe(false);
    expect(validation.error).toContain('Elevation change');
  });
});

describe('Issue 2: explicit reservedCost in validation.ts and commitValidation.ts', () => {
  it('prices prone stand-up reserve once in validateMovement/planMovement and enforces budget', () => {
    const grid = createHexGrid({ radius: 4 });
    const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };
    const context = movementCostContextForCapability(
      MovementType.Walk,
      capability,
    );
    const standingCost = getStandingCost(capability, 'normal');

    const planned = planMovement({
      grid,
      position: {
        unitId: 'u1',
        coord: ORIGIN,
        facing: Facing.North,
        prone: true,
      },
      destination: S(2),
      newFacing: Facing.South,
      movementType: MovementType.Walk,
      capability,
      movementContext: context,
      startsAfterStanding: true,
      reservedCost: standingCost,
    });
    expect(planned).toMatchObject({
      valid: true,
      mpCost: 4,
      heatGenerated: 1,
      path: ROUTE_S,
    });

    const overBudget = validateMovement({
      grid,
      position: {
        unitId: 'u1',
        coord: ORIGIN,
        facing: Facing.North,
        prone: true,
      },
      destination: S(2),
      newFacing: Facing.South,
      movementType: MovementType.Walk,
      capability: { walkMP: 3, runMP: 5, jumpMP: 0 },
      movementContext: context,
      startsAfterStanding: true,
      reservedCost: standingCost,
    });
    expect(overBudget).toMatchObject({
      valid: false,
      mpCost: 4,
      heatGenerated: 0,
    });
    expect(overBudget.error).toContain('Destination costs 4 MP');
  });

  it('prices hull-down Mek exit reserve once in validateMovement and commitValidation', () => {
    const grid = createHexGrid({ radius: 4 });
    const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };
    const unit: IUnitGameState = { ...makeUnitAtOrigin(), hullDown: true };
    const exitCost = getHullDownExitCost(unit, capability, MovementType.Walk);
    expect(exitCost).toBe(2);

    const validation = validateMovement({
      grid,
      position: {
        unitId: unit.id,
        coord: ORIGIN,
        facing: Facing.North,
        prone: false,
      },
      destination: NE(1),
      newFacing: Facing.Northeast,
      movementType: MovementType.Walk,
      capability,
      startsAfterStanding: true,
      reservedCost: exitCost,
    });
    expect(validation).toMatchObject({ valid: true, mpCost: 3 });

    const commit = validateCommittedMovement({
      grid,
      unit,
      to: NE(1),
      facing: Facing.Northeast,
      movementType: MovementType.Walk,
      capability,
    });
    expect(commit).toMatchObject({ valid: true, mpCost: 3 });
    expect(commit.valid ? commit.validatorDisagreement : null).toBeUndefined();
  });

  it('never interprets startsAfterStanding or position.prone as a price when reservedCost is omitted (legacy callers)', () => {
    const grid = createHexGrid({ radius: 4 });
    const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };

    // Legacy caller with already-reduced budget or external reserve addition:
    // startsAfterStanding only grants free initial turns, never adds 2 MP.
    const inPlace = validateMovement({
      grid,
      position: {
        unitId: 'u1',
        coord: ORIGIN,
        facing: Facing.North,
        prone: true,
      },
      destination: ORIGIN,
      newFacing: Facing.South,
      movementType: MovementType.Walk,
      capability: { walkMP: 2, runMP: 3, jumpMP: 0 },
      startsAfterStanding: true,
    });
    expect(inPlace).toMatchObject({ valid: true, mpCost: 0 });

    const twoHexes = validateMovement({
      grid,
      position: {
        unitId: 'u1',
        coord: ORIGIN,
        facing: Facing.North,
        prone: true,
      },
      destination: S(2),
      newFacing: Facing.South,
      movementType: MovementType.Walk,
      capability,
      startsAfterStanding: true,
    });
    expect(twoHexes).toMatchObject({ valid: true, mpCost: 2 });
  });

  it('keeps non-standing reserves distinct from free turns and preserves stand-in-place / stationary / jump reserve semantics', () => {
    const grid = createHexGrid({ radius: 4 });
    const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 5 };

    // Pending conversion reserve (1 MP) without startsAfterStanding:
    // 1 reserve + 2 turns (N->SE) + 1 entry = 4 MP.
    const conversionWalk = validateMovement({
      grid,
      position: {
        unitId: 'u1',
        coord: ORIGIN,
        facing: Facing.North,
        prone: false,
      },
      destination: SE(1),
      newFacing: Facing.Southeast,
      movementType: MovementType.Walk,
      capability,
      reservedCost: 1,
    });
    expect(conversionWalk).toMatchObject({ valid: true, mpCost: 4 });

    // Prone unit standing in place with insufficient Walk MP (walkMP 1, runMP 2 => stand costs 2):
    const insufficientStand = validateCommittedMovement({
      grid,
      unit: { ...makeUnitAtOrigin(), prone: true },
      to: ORIGIN,
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability: { walkMP: 1, runMP: 2, jumpMP: 0 },
    });
    expect(insufficientStand).toMatchObject({
      valid: false,
      reason: 'InsufficientMP',
      mpCost: 2,
    });

    // Prone unit with runMP 1 pays 1 MP (GetUpStep.java:62) and succeeds in place:
    const runMp1Stand = validateCommittedMovement({
      grid,
      unit: { ...makeUnitAtOrigin(), prone: true },
      to: ORIGIN,
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability: { walkMP: 1, runMP: 1, jumpMP: 0 },
    });
    expect(runMp1Stand).toMatchObject({ valid: true, mpCost: 1 });

    // Stationary prone unit is NOT charged stand-up reserve:
    const stationaryProne = validateCommittedMovement({
      grid,
      unit: { ...makeUnitAtOrigin(), prone: true },
      to: ORIGIN,
      facing: Facing.North,
      movementType: MovementType.Stationary,
      capability,
    });
    expect(stationaryProne).toMatchObject({ valid: true, mpCost: 0 });

    // Jump with explicit 2 MP reserve: 3 hexes + 2 reserve = 5 <= jumpMP 5 (valid),
    // 4 hexes + 2 reserve = 6 > jumpMP 5 (invalid), and elevation rise 4 > remaining jump MP 3 (invalid).
    const jumpValid = validateMovement({
      grid,
      position: {
        unitId: 'u1',
        coord: ORIGIN,
        facing: Facing.North,
        prone: false,
      },
      destination: N(3),
      newFacing: Facing.South,
      movementType: MovementType.Jump,
      capability,
      reservedCost: 2,
    });
    expect(jumpValid).toMatchObject({ valid: true, mpCost: 5 });

    const elevatedGrid = setHex(grid, N(1), '', 4);
    const jumpElevationBlocked = validateMovement({
      grid: elevatedGrid,
      position: {
        unitId: 'u1',
        coord: ORIGIN,
        facing: Facing.North,
        prone: false,
      },
      destination: N(1),
      newFacing: Facing.North,
      movementType: MovementType.Jump,
      capability,
      reservedCost: 2,
    });
    expect(jumpElevationBlocked).toMatchObject({ valid: false, mpCost: 3 });
    expect(jumpElevationBlocked.error).toContain('Jump elevation rise');

    // getValidDestinations respects explicit reservedCost:
    // walkMP 3 with 2 MP reserve + free initial turns and newFacing North:
    // ORIGIN (2 MP) and N(1) (2 + 1 = 3 MP) fit; off-North adjacent hexes
    // clear hasJustStood after step 1 and pay +1 final turn back to North (4 MP > 3).
    const dests = getValidDestinations({
      grid,
      position: {
        unitId: 'u1',
        coord: ORIGIN,
        facing: Facing.North,
        prone: true,
      },
      movementType: MovementType.Walk,
      capability: { walkMP: 3, runMP: 5, jumpMP: 0 },
      startsAfterStanding: true,
      reservedCost: 2,
    });
    expect(dests).toEqual([N(1), ORIGIN]);
    const destsWithoutReserve = getValidDestinations({
      grid,
      position: {
        unitId: 'u1',
        coord: ORIGIN,
        facing: Facing.North,
        prone: true,
      },
      movementType: MovementType.Walk,
      capability: { walkMP: 3, runMP: 5, jumpMP: 0 },
      startsAfterStanding: true,
    });
    expect(destsWithoutReserve.length).toBeGreaterThan(dests.length);
  });
});

describe('Issue 5: destination-only commitValidation uses declared-facing route while preserving explicit paths', () => {
  it('commits destination-only move along ROUTE_S at 7 MP when arrival-only projection.path (ROUTE_E) costs 8 MP with declared facing South', () => {
    const grid = twoCorridorGrid();
    const biped = makeUnitAtOrigin();
    const capability: IMovementCapability = { walkMP: 7, runMP: 11, jumpMP: 0 };

    // Confirm projection still picks ROUTE_E on arrival-facing tie (7 MP arriving SW).
    const projection = deriveMovementRangeHexForDestination(
      biped,
      MovementType.Walk,
      grid,
      capability,
      S(2),
    );
    expect(projection).toMatchObject({
      reachable: true,
      mpCost: 7,
      path: ROUTE_E,
    });

    const destinationOnly = validateCommittedMovement({
      grid,
      unit: biped,
      to: S(2),
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability,
    });
    expect(destinationOnly).toMatchObject({
      valid: true,
      mpCost: 7,
      heatGenerated: 1,
      path: ROUTE_S,
    });
    expect(
      destinationOnly.valid ? destinationOnly.validatorDisagreement : null,
    ).toBeUndefined();

    // At Walk 8, destination-only still chooses the strictly cheaper declared-facing ROUTE_S (7 MP vs 8 MP).
    const destinationOnlyWalk8 = validateCommittedMovement({
      grid,
      unit: biped,
      to: S(2),
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability: { walkMP: 8, runMP: 12, jumpMP: 0 },
    });
    expect(destinationOnlyWalk8).toMatchObject({
      valid: true,
      mpCost: 7,
      path: ROUTE_S,
    });
  });

  it('preserves explicit supplied paths (rejects unaffordable ROUTE_E at Walk 7 and keeps ROUTE_E at Walk 8)', () => {
    const grid = twoCorridorGrid();
    const biped = makeUnitAtOrigin();

    const rejectedSupplied = validateCommittedMovement({
      grid,
      unit: biped,
      to: S(2),
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability: { walkMP: 7, runMP: 11, jumpMP: 0 },
      path: ROUTE_E,
    });
    expect(rejectedSupplied).toMatchObject({
      valid: false,
      reason: 'InsufficientMP',
      mpCost: 8,
    });

    const acceptedSupplied = validateCommittedMovement({
      grid,
      unit: biped,
      to: S(2),
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability: { walkMP: 8, runMP: 12, jumpMP: 0 },
      path: ROUTE_E,
    });
    expect(acceptedSupplied).toMatchObject({
      valid: true,
      mpCost: 8,
      path: ROUTE_E,
    });
  });

  it('still rejects when neither route fits the declared final facing and preserves environmental/PSR rejections', () => {
    const grid = twoCorridorGrid();
    const biped = makeUnitAtOrigin();
    const capability: IMovementCapability = { walkMP: 7, runMP: 11, jumpMP: 0 };

    // Facing North at S(2): ROUTE_E costs 9 MP (7 + SW->N 2), ROUTE_S costs 10 MP (7 + S->N 3).
    const rejectedNorth = validateCommittedMovement({
      grid,
      unit: biped,
      to: S(2),
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability,
    });
    expect(rejectedNorth).toMatchObject({
      valid: false,
      reason: 'InsufficientMP',
      mpCost: 9,
    });

    // Environmental Nightwalker Run prohibition still rejects cleanly.
    const night = createEnvironmentalConditions({ light: 'night' });
    const nightwalker = { ...biped, abilities: ['tm_nightwalker'] };
    const nightRun = validateCommittedMovement({
      grid: createHexGrid({ radius: 3 }),
      unit: nightwalker,
      to: N(1),
      facing: Facing.North,
      movementType: MovementType.Run,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      environmentalConditions: night,
    });
    expect(nightRun).toMatchObject({
      valid: false,
      reason: 'TerrainBlocked',
    });
  });
});
