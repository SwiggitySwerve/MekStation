/**
 * Read-only, opt-in movement calculation audit tests over actual production
 * values (step breakdown, path pricing, turn-aware search, reachable
 * projection, preview/intent routing, validation/planning, commit validation,
 * and live event-owned InteractiveSession movement commits).
 *
 * Parity citations verified against pinned MegaMek
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587` (`goalPins.megamek`,
 * `config/reference-policy/derivation.json`), under
 * `megamek/src/megamek/common/`:
 * - Base entry cost (`mp = 1`), terrain sum (`WOODS` level, `ROUGH`), Depth-1
 *   water wading (`+1`), and elevation delta:
 *   `moves/MoveStep.java:3293,3405-3460,3475-3577`, `Hex.java:677-683`,
 *   `units/Terrain.java:443-444,554-563`.
 * - Run/Sprint water entry allowed on first step, blocked on step 2+
 *   (`!isFirstStep()`): `moves/MoveStep.java:4091-4103`.
 * - Step MP accumulation (`addMpUsed(getMp())`) and hexes entered
 *   (`addDistance(1)`): `moves/MoveStep.java:580,899`.
 * - Standard, jump (0 MP), infantry/BA free turns, and `hasJustStood` free
 *   initial turns: `moves/TurnStep.java:76-79`, `moves/GetUpStep.java:62-63`,
 *   `moves/CarefulStandStep.java:61-67`, `moves/MoveStep.java:575,3180-3182`.
 * - Tripod intact-legs consecutive turns: `moves/TurnStep.java:90-96`,
 *   `units/Mek.java:1397-1404`.
 * - Jump point-to-point distance cost (0 terrain/elevation/turning):
 *   `moves/MoveStep.java:757-760,3293,3310,3381-3384`, `moves/TurnStep.java:77`.
 * - Turn-aware shortest path by total MP used (`CoordsWithFacing`):
 *   `pathfinder/MovePathFinder.java:55`,
 *   `pathfinder/ShortestPathFinder.java:100-106`,
 *   `pathfinder/comparators/MovePathMPCostComparator.java:46-48`.
 */
import { describe, expect, it } from '@jest/globals';

import { applyInteractiveSessionMovement } from '@/engine/InteractiveSession.actions.movement';
import {
  GameEventType,
  GamePhase,
  type IGameSession,
  type IGameUnit,
  type IMovementDeclaredPayload,
  type IMovementInvalidPayload,
} from '@/types/gameplay';
import { createDamageAppliedEvent } from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  goProne,
  startGame,
} from '@/utils/gameplay/gameSession';

import {
  auditMovementCalculation,
  observeMovementDeclaredPayload,
  observeMovementInvalidPayload,
  observeRouteLeg,
  observeTurnAwareSearchRoute,
  type IMovementCalculationAudit,
} from '../calculationAudit';
import { movementCostContextForCapability } from '../calculations';
import { facingForPathEnd } from '../eventPath';
import { groundTurnRulesForUnit } from '../groundTurnRules';
import { getHullDownExitCost } from '../hullDownExit';
import { routeLeg } from '../intentRouting';
import { createPathSearchSpace } from '../pathfinding';
import { TurnAwareGroundSearch } from '../turnAwareGroundSearch';
import {
  calculateGroundPathMpCost,
  getStandingCost,
  planMovement,
  validateMovement,
} from '../validation';
import {
  Facing,
  GameSide,
  MovementType,
  TerrainType,
  createHexGrid,
  deriveMovementRangeHexForDestination,
  deriveReachableHexes,
  setHex,
  terrainStringFromFeatures,
  validateCommittedMovement,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IUnitGameState,
} from './reachable.test-helpers';

/** First Player deploy hex from `deployPlacementsFor` (facing North). */
const START: IHexCoordinate = { q: -2, r: 5 };
const offset = (dq: number, dr: number): IHexCoordinate => ({
  q: START.q + dq,
  r: START.r + dr,
});
const N = (n: number): IHexCoordinate => offset(0, -n);
const S = (n: number): IHexCoordinate => offset(0, n);
const SE = (n: number): IHexCoordinate => offset(n, 0);
const NE = (n: number): IHexCoordinate => offset(n, -n);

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

function twoCorridorGrid(): IHexGrid {
  let grid = createHexGrid({ radius: 10 });
  for (const hex of grid.hexes.values()) {
    grid = setHex(grid, hex.coord, '', 5);
  }
  grid = setHex(grid, START, '', 0);
  grid = setHex(grid, S(2), '', 0);
  // Route S: straight South over a level-1 hill -> entry 2 + 2 = 4 MP.
  grid = setHex(grid, S(1), '', 1);
  // Route E: flat clear arc START->SE(1)->offset(1,1)->S(2) -> entry 1 + 1 + 1 = 3 MP.
  grid = setHex(grid, SE(1), '', 0);
  grid = setHex(grid, offset(1, 1), '', 0);
  return grid;
}

function createMovementPhaseSession(
  options: {
    readonly unitOverrides?: Partial<IGameUnit>;
    readonly optionalRules?: readonly string[];
  } = {},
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
      ...options.unitOverrides,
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
      optionalRules: [...(options.optionalRules ?? [])],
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

function fixed2d6(total: number) {
  return () => ({
    dice: total >= 7 ? [6, total - 6] : [1, total - 1],
    total,
    isSnakeEyes: total === 2,
    isBoxcars: total === 12,
  });
}

function commitAndObserve(input: {
  readonly session: IGameSession;
  readonly grid: IHexGrid;
  readonly capability: IMovementCapability;
  readonly to: IHexCoordinate;
  readonly facing: Facing;
  readonly movementType: MovementType;
  readonly path?: readonly IHexCoordinate[];
  readonly diceRoller?: ReturnType<typeof fixed2d6>;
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
    diceRoller: input.diceRoller,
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

describe('movement calculation audit (read-only, opt-in)', () => {
  it('traces an unchanged normal ground path across search, reachable, preview, validation, commitValidation and live commit with zero findings', () => {
    const grid = createHexGrid({ radius: 10 });
    const session = createMovementPhaseSession();
    const unit = session.currentState.units.u1;
    const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };
    const path: readonly IHexCoordinate[] = [START, N(1), N(2), N(3)];
    const destination = N(3);
    const toFacing = Facing.North;
    const context = movementCostContextForCapability(
      MovementType.Walk,
      capability,
    );
    const turnRules = groundTurnRulesForUnit(unit, capability);

    const search = new TurnAwareGroundSearch({
      space: createPathSearchSpace(grid, START, 'walk', context),
      fromFacing: unit.facing,
      maxCost: capability.walkMP,
      turnRules,
    });
    const searchRoute = search.routeTo(destination, toFacing);
    const reachable = deriveMovementRangeHexForDestination(
      unit,
      MovementType.Walk,
      grid,
      capability,
      destination,
    );
    const envelopeMatch = deriveReachableHexes(
      unit,
      MovementType.Walk,
      grid,
      capability,
    ).find(
      (cell) => cell.hex.q === destination.q && cell.hex.r === destination.r,
    );
    expect(envelopeMatch).toStrictEqual(reachable);

    const leg = routeLeg({
      unitId: unit.id,
      grid,
      from: { hex: START, facing: unit.facing },
      to: destination,
      mode: MovementType.Walk,
      capability,
      currentHeat: 0,
      consumedMp: 0,
      startsMove: true,
      movementContext: context,
      turnRules,
    });
    const planned = planMovement({
      grid,
      position: {
        unitId: unit.id,
        coord: START,
        facing: unit.facing,
        prone: false,
      },
      destination,
      newFacing: toFacing,
      movementType: MovementType.Walk,
      capability,
      movementContext: context,
      turnRules,
    });
    const commitValidation = validateCommittedMovement({
      grid,
      unit,
      to: destination,
      facing: toFacing,
      movementType: MovementType.Walk,
      capability,
      path,
    });
    const committed = commitAndObserve({
      session,
      grid,
      capability,
      to: destination,
      facing: toFacing,
      movementType: MovementType.Walk,
      path,
    });

    const audit = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      context,
      fromFacing: unit.facing,
      toFacing,
      turnRules,
      reserved: 0,
      observations: {
        search: observeTurnAwareSearchRoute(searchRoute, {
          includesFinalFacing: true,
        }),
        reachable,
        preview: observeRouteLeg(leg),
        validation: {
          ...planned,
          groundPathMpCost: calculateGroundPathMpCost(
            grid,
            path,
            'walk',
            unit.facing,
            toFacing,
            context,
            { turnRules },
          ),
        },
        commitValidation,
        committed,
      },
    });

    expectZeroFindings(audit);
    expect(audit.totals).toEqual({
      hexes: 3,
      entryMp: 3,
      arrivalTurningMp: 0,
      finalFacingTurningMp: 0,
      totalTurningMp: 0,
      reservedMp: 0,
      arrivalTotalMp: 3,
      totalMp: 3,
    });
    expectExactStages(audit, {
      'movement.step.1.base': 1,
      'movement.step.1.terrain': 0,
      'movement.step.1.elevation': 0,
      'movement.step.1.subtotal': 1,
      'movement.step.1.turn': 0,
      'movement.step.1.total': 1,
      'movement.step.2.subtotal': 1,
      'movement.step.2.turn': 0,
      'movement.step.2.total': 1,
      'movement.step.3.subtotal': 1,
      'movement.step.3.turn': 0,
      'movement.step.3.total': 1,
      'movement.path.hexes': 3,
      'movement.path.entry': 3,
      'movement.path.turning.arrival': 0,
      'movement.path.turning.final_facing': 0,
      'movement.path.turning.total': 0,
      'movement.path.reserved': 0,
      'movement.path.arrival_mp': 3,
      'movement.path.mp': 3,
      'movement.handoff.search.steps': 3,
      'movement.handoff.search.path_mismatch': 0,
      'movement.handoff.search.mp': 3,
      'movement.handoff.reachable.steps': 3,
      'movement.handoff.reachable.path_mismatch': 0,
      'movement.handoff.reachable.final_step_terrain': 0,
      'movement.handoff.reachable.final_step_elevation': 0,
      'movement.handoff.reachable.turning': 0,
      'movement.handoff.reachable.mp': 3,
      'movement.handoff.preview.steps': 3,
      'movement.handoff.preview.path_mismatch': 0,
      'movement.handoff.preview.mp': 3,
      'movement.handoff.validation.ground_path_mp': 3,
      'movement.handoff.validation.steps': 3,
      'movement.handoff.validation.path_mismatch': 0,
      'movement.handoff.validation.mp': 3,
      'movement.handoff.commit_validation.steps': 3,
      'movement.handoff.commit_validation.path_mismatch': 0,
      'movement.handoff.commit_validation.validator_disagreement': 0,
      'movement.handoff.commit_validation.mp': 3,
      'movement.handoff.committed.steps': 3,
      'movement.handoff.committed.path_mismatch': 0,
      'movement.handoff.committed.hexes_moved': 3,
      'movement.handoff.committed.mp': 3,
    });
    expect(
      audit.stages.every((stage) => stage.id.startsWith('movement.')),
    ).toBe(true);
    expect(audit.stages.every((stage) => stage.policy === 'integer')).toBe(
      true,
    );

    const stageIds = audit.stages.map((stage) => stage.id);
    expect(stageIds.indexOf('movement.step.1.base')).toBeLessThan(
      stageIds.indexOf('movement.step.1.subtotal'),
    );
    expect(stageIds.indexOf('movement.step.1.subtotal')).toBeLessThan(
      stageIds.indexOf('movement.step.2.base'),
    );
    expect(stageIds.indexOf('movement.step.3.total')).toBeLessThan(
      stageIds.indexOf('movement.path.entry'),
    );
    expect(stageIds.indexOf('movement.path.mp')).toBeLessThan(
      stageIds.indexOf('movement.handoff.reachable.mp'),
    );
    expect(stageIds.indexOf('movement.handoff.reachable.mp')).toBeLessThan(
      stageIds.indexOf('movement.handoff.committed.mp'),
    );
  });

  it('traces terrain and elevation components across search, reachable, preview, validation, commitValidation and live commit at 6 MP with zero findings', () => {
    let grid = createHexGrid({ radius: 10 });
    // Pinned MegaMek (MoveStep.java:3293,3405-3411,3475-3577; Terrain.java:443-444,554-563):
    // Step 1: N(1) Light Woods (+1 terrain), elev 0->1 (+1 elev), base 1, turn 0 -> 3 MP.
    // Step 2: N(2) Rough (+1 terrain), elev 1->2 (+1 elev), base 1, turn 0 -> 3 MP.
    // Straight path total = 6 MP <= Walk 6 (flanking detour costs 8 MP > Walk 6).
    grid = setHex(grid, N(1), LIGHT_WOODS, 1);
    grid = setHex(grid, N(2), ROUGH, 2);
    const session = createMovementPhaseSession();
    const unit = session.currentState.units.u1;
    const capability: IMovementCapability = { walkMP: 6, runMP: 9, jumpMP: 0 };
    const path: readonly IHexCoordinate[] = [START, N(1), N(2)];
    const destination = N(2);
    const toFacing = Facing.North;
    const context = movementCostContextForCapability(
      MovementType.Walk,
      capability,
    );
    const turnRules = groundTurnRulesForUnit(unit, capability);

    const search = new TurnAwareGroundSearch({
      space: createPathSearchSpace(grid, START, 'walk', context),
      fromFacing: unit.facing,
      maxCost: capability.walkMP,
      turnRules,
    });
    const searchRoute = search.routeTo(destination, toFacing);
    const reachable = deriveMovementRangeHexForDestination(
      unit,
      MovementType.Walk,
      grid,
      capability,
      destination,
    );
    const leg = routeLeg({
      unitId: unit.id,
      grid,
      from: { hex: START, facing: unit.facing },
      to: destination,
      mode: MovementType.Walk,
      capability,
      currentHeat: 0,
      consumedMp: 0,
      startsMove: true,
      movementContext: context,
      turnRules,
    });
    const planned = planMovement({
      grid,
      position: {
        unitId: unit.id,
        coord: START,
        facing: unit.facing,
        prone: false,
      },
      destination,
      newFacing: toFacing,
      movementType: MovementType.Walk,
      capability,
      movementContext: context,
      turnRules,
    });
    const groundPathMpCost = calculateGroundPathMpCost(
      grid,
      path,
      'walk',
      unit.facing,
      toFacing,
      context,
      { turnRules },
    );
    const commitValidation = validateCommittedMovement({
      grid,
      unit,
      to: destination,
      facing: toFacing,
      movementType: MovementType.Walk,
      capability,
      path,
    });
    const committed = commitAndObserve({
      session,
      grid,
      capability,
      to: destination,
      facing: toFacing,
      movementType: MovementType.Walk,
      path,
    });

    expect(leg).toMatchObject({
      mpCost: 6,
      path: [N(1), N(2)],
      to: { hex: destination, facingChange: 0 },
    });

    const audit = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      context,
      fromFacing: unit.facing,
      toFacing,
      turnRules,
      reserved: 0,
      observations: {
        search: observeTurnAwareSearchRoute(searchRoute, {
          includesFinalFacing: true,
        }),
        reachable,
        preview: observeRouteLeg(leg),
        validation: { ...planned, groundPathMpCost },
        commitValidation,
        committed,
      },
    });
    expectZeroFindings(audit);
    expect(audit.steps).toHaveLength(2);
    expect(audit.steps[0].breakdown).toMatchObject({
      baseCost: 1,
      terrainCost: 1,
      elevationCost: 1,
      mpCost: 3,
    });
    expect(audit.steps[1].breakdown).toMatchObject({
      baseCost: 1,
      terrainCost: 1,
      elevationCost: 1,
      mpCost: 3,
    });
    expect(audit.totals).toEqual({
      hexes: 2,
      entryMp: 6,
      arrivalTurningMp: 0,
      finalFacingTurningMp: 0,
      totalTurningMp: 0,
      reservedMp: 0,
      arrivalTotalMp: 6,
      totalMp: 6,
    });
    expectExactStages(audit, {
      'movement.step.1.base': 1,
      'movement.step.1.terrain': 1,
      'movement.step.1.elevation': 1,
      'movement.step.1.subtotal': 3,
      'movement.step.1.turn': 0,
      'movement.step.1.total': 3,
      'movement.step.2.base': 1,
      'movement.step.2.terrain': 1,
      'movement.step.2.elevation': 1,
      'movement.step.2.subtotal': 3,
      'movement.step.2.turn': 0,
      'movement.step.2.total': 3,
      'movement.path.hexes': 2,
      'movement.path.entry': 6,
      'movement.path.turning.arrival': 0,
      'movement.path.turning.final_facing': 0,
      'movement.path.turning.total': 0,
      'movement.path.reserved': 0,
      'movement.path.arrival_mp': 6,
      'movement.path.mp': 6,
      'movement.handoff.search.steps': 2,
      'movement.handoff.search.path_mismatch': 0,
      'movement.handoff.search.mp': 6,
      'movement.handoff.reachable.steps': 2,
      'movement.handoff.reachable.path_mismatch': 0,
      'movement.handoff.reachable.final_step_terrain': 1,
      'movement.handoff.reachable.final_step_elevation': 1,
      'movement.handoff.reachable.turning': 0,
      'movement.handoff.reachable.mp': 6,
      'movement.handoff.preview.steps': 2,
      'movement.handoff.preview.path_mismatch': 0,
      'movement.handoff.preview.mp': 6,
      'movement.handoff.validation.ground_path_mp': 6,
      'movement.handoff.validation.steps': 2,
      'movement.handoff.validation.path_mismatch': 0,
      'movement.handoff.validation.mp': 6,
      'movement.handoff.commit_validation.steps': 2,
      'movement.handoff.commit_validation.path_mismatch': 0,
      'movement.handoff.commit_validation.validator_disagreement': 0,
      'movement.handoff.commit_validation.mp': 6,
      'movement.handoff.committed.steps': 2,
      'movement.handoff.committed.path_mismatch': 0,
      'movement.handoff.committed.hexes_moved': 2,
      'movement.handoff.committed.mp': 6,
    });
  });

  it('audits intact tripod consecutive turns across search, reachable, preview (Walk 5 and Walk 6), validation, commitValidation and live commit at 5 MP with zero findings', () => {
    const grid = twoCorridorGrid();
    const session = createMovementPhaseSession({
      unitOverrides: { isTripod: true },
    });
    const tripod = session.currentState.units.u1;
    // Pinned MegaMek (TurnStep.java:92-96, Mek.java:1397-1404, MovePathFinder.java:55):
    // Intact Tripod turns N->S (3 facings) for 1 MP total (first turn 1, consecutive 0).
    // ROUTE_S: step 1 elev 0->1 (2 entry + 1 turn = 3 MP) + step 2 elev 1->0 (2 entry + 0 turn = 2 MP) = 5 MP.
    // ROUTE_E: flat clear detour costs 3 entry + 3 turns (N->SE, SE->S, S->SW) = 6 MP arrival.
    const capability: IMovementCapability = { walkMP: 5, runMP: 8, jumpMP: 0 };
    const destination = S(2);
    const toFacing = Facing.South;
    const context = movementCostContextForCapability(
      MovementType.Walk,
      capability,
    );
    const turnRules = groundTurnRulesForUnit(tripod, capability);

    const search = new TurnAwareGroundSearch({
      space: createPathSearchSpace(grid, START, 'walk', context),
      fromFacing: tripod.facing,
      maxCost: capability.walkMP,
      turnRules,
    });
    const searchRoute = search.routeTo(destination, toFacing);
    const reachable = deriveMovementRangeHexForDestination(
      tripod,
      MovementType.Walk,
      grid,
      capability,
      destination,
    );
    const legAtWalk5 = routeLeg({
      unitId: tripod.id,
      grid,
      from: { hex: START, facing: tripod.facing },
      to: destination,
      mode: MovementType.Walk,
      capability,
      currentHeat: 0,
      consumedMp: 0,
      startsMove: true,
      movementContext: context,
      turnRules,
    });
    const planned = planMovement({
      grid,
      position: {
        unitId: tripod.id,
        coord: START,
        facing: tripod.facing,
        prone: false,
      },
      destination,
      newFacing: toFacing,
      movementType: MovementType.Walk,
      capability,
      movementContext: context,
      turnRules,
    });
    const groundPathMpCost = calculateGroundPathMpCost(
      grid,
      ROUTE_S,
      'walk',
      tripod.facing,
      toFacing,
      context,
      { turnRules },
    );
    const commitValidation = validateCommittedMovement({
      grid,
      unit: tripod,
      to: destination,
      facing: toFacing,
      movementType: MovementType.Walk,
      capability,
    });
    const committed = commitAndObserve({
      session,
      grid,
      capability,
      to: destination,
      facing: toFacing,
      movementType: MovementType.Walk,
    });

    expect(legAtWalk5).toMatchObject({
      mpCost: 5,
      path: [S(1), S(2)],
    });

    const coreAudit = auditMovementCalculation({
      grid,
      path: ROUTE_S,
      movementType: 'walk',
      context,
      fromFacing: tripod.facing,
      toFacing,
      turnRules,
      reserved: 0,
      observations: {
        search: observeTurnAwareSearchRoute(searchRoute, {
          includesFinalFacing: true,
        }),
        reachable,
        preview: observeRouteLeg(legAtWalk5),
        validation: { ...planned, groundPathMpCost },
        commitValidation,
        committed,
      },
    });
    expectZeroFindings(coreAudit);
    expect(coreAudit.totals).toEqual({
      hexes: 2,
      entryMp: 4,
      arrivalTurningMp: 1,
      finalFacingTurningMp: 0,
      totalTurningMp: 1,
      reservedMp: 0,
      arrivalTotalMp: 5,
      totalMp: 5,
    });
    expectExactStages(coreAudit, {
      'movement.step.1.base': 1,
      'movement.step.1.terrain': 0,
      'movement.step.1.elevation': 1,
      'movement.step.1.subtotal': 2,
      'movement.step.1.turn': 1,
      'movement.step.1.total': 3,
      'movement.step.2.base': 1,
      'movement.step.2.terrain': 0,
      'movement.step.2.elevation': 1,
      'movement.step.2.subtotal': 2,
      'movement.step.2.turn': 0,
      'movement.step.2.total': 2,
      'movement.path.hexes': 2,
      'movement.path.entry': 4,
      'movement.path.turning.arrival': 1,
      'movement.path.turning.final_facing': 0,
      'movement.path.turning.total': 1,
      'movement.path.reserved': 0,
      'movement.path.arrival_mp': 5,
      'movement.path.mp': 5,
      'movement.handoff.search.steps': 2,
      'movement.handoff.search.path_mismatch': 0,
      'movement.handoff.search.mp': 5,
      'movement.handoff.reachable.steps': 2,
      'movement.handoff.reachable.path_mismatch': 0,
      'movement.handoff.reachable.final_step_terrain': 0,
      'movement.handoff.reachable.final_step_elevation': 1,
      'movement.handoff.reachable.turning': 1,
      'movement.handoff.reachable.mp': 5,
      'movement.handoff.preview.steps': 2,
      'movement.handoff.preview.path_mismatch': 0,
      'movement.handoff.preview.mp': 5,
      'movement.handoff.validation.ground_path_mp': 5,
      'movement.handoff.validation.steps': 2,
      'movement.handoff.validation.path_mismatch': 0,
      'movement.handoff.validation.mp': 5,
      'movement.handoff.commit_validation.steps': 2,
      'movement.handoff.commit_validation.path_mismatch': 0,
      'movement.handoff.commit_validation.validator_disagreement': 0,
      'movement.handoff.commit_validation.mp': 5,
      'movement.handoff.committed.steps': 2,
      'movement.handoff.committed.path_mismatch': 0,
      'movement.handoff.committed.hexes_moved': 2,
      'movement.handoff.committed.mp': 5,
    });

    // At Walk 6, `routeLeg` also selects the 5 MP hill route rather than the 6 MP clear detour.
    const legAtWalk6 = routeLeg({
      unitId: tripod.id,
      grid,
      from: { hex: START, facing: tripod.facing },
      to: destination,
      mode: MovementType.Walk,
      capability: { walkMP: 6, runMP: 9, jumpMP: 0 },
      currentHeat: 0,
      consumedMp: 0,
      startsMove: true,
      movementContext: context,
      turnRules,
    });
    expect(legAtWalk6).toMatchObject({
      mpCost: 5,
      path: [S(1), S(2)],
    });
    const previewAuditWalk6 = auditMovementCalculation({
      grid,
      path: ROUTE_S,
      movementType: 'walk',
      context,
      fromFacing: tripod.facing,
      toFacing,
      turnRules,
      reserved: 0,
      observations: {
        preview: observeRouteLeg(legAtWalk6),
      },
    });
    expectZeroFindings(previewAuditWalk6);
    expectExactStages(previewAuditWalk6, {
      'movement.handoff.preview.steps': 2,
      'movement.handoff.preview.path_mismatch': 0,
      'movement.handoff.preview.mp': 5,
    });

    // Native rule boundary (`TurnStep.java:92-96`, `Mek.java:1397-1404`):
    // A tripod with any bad leg (`atLeastOneBadLeg()`) loses the consecutive-turn
    // discount and pays 3 MP for N->S (4 entry + 3 turns = 7 MP along ROUTE_S).
    let damagedSession = createMovementPhaseSession({
      unitOverrides: { isTripod: true },
    });
    damagedSession = appendEvent(
      damagedSession,
      createDamageAppliedEvent({
        gameId: damagedSession.id,
        sequence: damagedSession.events.length,
        turn: damagedSession.currentState.turn,
        unitId: 'u1',
        location: 'center_leg',
        damage: 40,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      }),
    );
    const damagedTripod = damagedSession.currentState.units.u1;
    expect(damagedTripod.destroyedLocations).toContain('center_leg');
    const damagedCap: IMovementCapability = { walkMP: 7, runMP: 11, jumpMP: 0 };
    const damagedContext = movementCostContextForCapability(
      MovementType.Walk,
      damagedCap,
    );
    const damagedTurnRules = groundTurnRulesForUnit(damagedTripod, damagedCap);
    const damagedSearch = new TurnAwareGroundSearch({
      space: createPathSearchSpace(grid, START, 'walk', damagedContext),
      fromFacing: damagedTripod.facing,
      maxCost: damagedCap.walkMP,
      turnRules: damagedTurnRules,
    });
    const damagedPlanned = planMovement({
      grid,
      position: {
        unitId: damagedTripod.id,
        coord: START,
        facing: damagedTripod.facing,
        prone: false,
      },
      destination,
      newFacing: toFacing,
      movementType: MovementType.Walk,
      capability: damagedCap,
      movementContext: damagedContext,
      turnRules: damagedTurnRules,
    });
    const damagedAudit = auditMovementCalculation({
      grid,
      path: ROUTE_S,
      movementType: 'walk',
      context: damagedContext,
      fromFacing: damagedTripod.facing,
      toFacing,
      turnRules: damagedTurnRules,
      reserved: 0,
      observations: {
        search: observeTurnAwareSearchRoute(
          damagedSearch.routeTo(destination, toFacing),
          { includesFinalFacing: true },
        ),
        validation: damagedPlanned,
      },
    });
    expectZeroFindings(damagedAudit);
    expectExactStages(damagedAudit, {
      'movement.step.1.turn': 3,
      'movement.path.turning.total': 3,
      'movement.path.mp': 7,
      'movement.handoff.search.mp': 7,
      'movement.handoff.validation.mp': 7,
    });

    // The lost leg leaves 1 MP (`TripodMek.java:182-194`), so the walk above is
    // out of reach and the commit shows the rule on the spot: two hexsides
    // are one turn's price for the intact tripod and too much for this one.
    const oneMp: IMovementCapability = { walkMP: 1, runMP: 1, jumpMP: 0 };
    const turnOnTheSpot = (
      turning: IGameSession,
      cap: IMovementCapability,
      facing: Facing,
    ) => {
      const move = {
        grid,
        capability: cap,
        to: START,
        facing,
        movementType: MovementType.Walk,
      };
      const checked = validateCommittedMovement({
        ...move,
        unit: turning.currentState.units.u1,
      });
      const committed = commitAndObserve({ ...move, session: turning });
      expect(committed?.valid).toBe(checked.valid);
      return checked;
    };
    const intactSession = createMovementPhaseSession({
      unitOverrides: { isTripod: true },
    });
    expect(turnOnTheSpot(intactSession, oneMp, Facing.Southeast)).toMatchObject(
      { valid: true, mpCost: 1 },
    );
    expect(
      turnOnTheSpot(damagedSession, damagedCap, Facing.Northeast),
    ).toMatchObject({ valid: true, mpCost: 1 });
    expect(
      turnOnTheSpot(damagedSession, damagedCap, Facing.Southeast),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 2 });
  });

  it('audits prone stand-up, hull-down exit, and post-step-1 turn clearing with explicit reservedCost and zero findings', () => {
    const grid = createHexGrid({ radius: 10 });
    const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };
    const context = movementCostContextForCapability(
      MovementType.Walk,
      capability,
    );

    // 1. Prone stand-up (GetUpStep.java:62-63 -> 2 MP, hasJustStood = true)
    //    + free initial turn N->S (TurnStep.java:77 -> 0 MP)
    //    + 2 clear hexes (MoveStep.java:3293,575 -> 2 MP) = 4 MP total.
    let proneSession = createMovementPhaseSession();
    proneSession = goProne(proneSession, 'u1');
    proneSession = advanceToNextTurnMovement(proneSession, grid, capability);
    const proneUnit: IUnitGameState = proneSession.currentState.units.u1;
    expect(proneUnit.prone).toBe(true);

    const standingCost = getStandingCost(capability, 'normal');
    expect(standingCost).toBe(2);
    const proneTurnRules = groundTurnRulesForUnit(proneUnit, capability);
    const proneSearch = new TurnAwareGroundSearch({
      space: createPathSearchSpace(grid, START, 'walk', context),
      fromFacing: proneUnit.facing,
      maxCost: capability.walkMP - standingCost,
      turnRules: proneTurnRules,
      startsAfterStanding: true,
    });
    const proneSearchRoute = proneSearch.routeTo(S(2), Facing.South);
    const proneReachable = deriveMovementRangeHexForDestination(
      proneUnit,
      MovementType.Walk,
      grid,
      capability,
      S(2),
    );
    const proneLeg = routeLeg({
      unitId: proneUnit.id,
      grid,
      from: { hex: START, facing: proneUnit.facing },
      to: S(2),
      mode: MovementType.Walk,
      capability,
      currentHeat: 0,
      consumedMp: standingCost,
      startsMove: true,
      movementContext: context,
      turnRules: proneTurnRules,
      startsAfterStanding: true,
    });
    const proneValidation = validateMovement({
      grid,
      position: {
        unitId: proneUnit.id,
        coord: START,
        facing: proneUnit.facing,
        prone: true,
      },
      destination: S(2),
      newFacing: Facing.South,
      movementType: MovementType.Walk,
      capability,
      movementContext: context,
      turnRules: proneTurnRules,
      startsAfterStanding: true,
      reservedCost: standingCost,
    });
    const proneGroundPathMp = calculateGroundPathMpCost(
      grid,
      ROUTE_S,
      'walk',
      proneUnit.facing,
      Facing.South,
      context,
      { turnRules: proneTurnRules, startsAfterStanding: true },
    );
    const proneCommitValidation = validateCommittedMovement({
      grid,
      unit: proneUnit,
      to: S(2),
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability,
      path: ROUTE_S,
    });
    const proneCommitted = commitAndObserve({
      session: proneSession,
      grid,
      capability,
      to: S(2),
      facing: Facing.South,
      movementType: MovementType.Walk,
      path: ROUTE_S,
      diceRoller: fixed2d6(12),
    });

    expect(proneValidation).toMatchObject({ valid: true, mpCost: 4 });
    expect(proneLeg).toMatchObject({ mpCost: 2, path: [S(1), S(2)] });

    const proneAudit = auditMovementCalculation({
      grid,
      path: ROUTE_S,
      movementType: 'walk',
      context,
      fromFacing: proneUnit.facing,
      toFacing: Facing.South,
      turnRules: proneTurnRules,
      startsAfterStanding: true,
      reserved: { standing: standingCost, total: standingCost },
      observations: {
        search: observeTurnAwareSearchRoute(proneSearchRoute, {
          includesFinalFacing: true,
          includesReserved: false,
        }),
        reachable: proneReachable,
        preview: observeRouteLeg(proneLeg),
        validation: {
          ...proneValidation,
          groundPathMpCost: proneGroundPathMp,
        },
        commitValidation: proneCommitValidation,
        committed: proneCommitted,
      },
    });

    expectZeroFindings(proneAudit);
    expect(proneAudit.totals).toEqual({
      hexes: 2,
      entryMp: 2,
      arrivalTurningMp: 0,
      finalFacingTurningMp: 0,
      totalTurningMp: 0,
      reservedMp: 2,
      arrivalTotalMp: 4,
      totalMp: 4,
    });
    expectExactStages(proneAudit, {
      'movement.step.1.subtotal': 1,
      'movement.step.1.turn': 0,
      'movement.step.1.total': 1,
      'movement.step.2.subtotal': 1,
      'movement.step.2.turn': 0,
      'movement.step.2.total': 1,
      'movement.path.hexes': 2,
      'movement.path.entry': 2,
      'movement.path.turning.arrival': 0,
      'movement.path.turning.final_facing': 0,
      'movement.path.turning.total': 0,
      'movement.path.reserved': 2,
      'movement.path.arrival_mp': 4,
      'movement.path.mp': 4,
      'movement.handoff.search.steps': 2,
      'movement.handoff.search.path_mismatch': 0,
      'movement.handoff.search.mp': 2,
      'movement.handoff.reachable.steps': 2,
      'movement.handoff.reachable.path_mismatch': 0,
      'movement.handoff.reachable.turning': 0,
      'movement.handoff.reachable.reserved': 2,
      'movement.handoff.reachable.mp': 4,
      'movement.handoff.preview.steps': 2,
      'movement.handoff.preview.path_mismatch': 0,
      'movement.handoff.preview.mp': 2,
      'movement.handoff.validation.ground_path_mp': 2,
      'movement.handoff.validation.mp': 4,
      'movement.handoff.commit_validation.steps': 2,
      'movement.handoff.commit_validation.path_mismatch': 0,
      'movement.handoff.commit_validation.validator_disagreement': 0,
      'movement.handoff.commit_validation.mp': 4,
      'movement.handoff.committed.steps': 2,
      'movement.handoff.committed.path_mismatch': 0,
      'movement.handoff.committed.hexes_moved': 2,
      'movement.handoff.committed.mp': 4,
    });

    // 2. Hull-down Mek exit (GetUpStep.java:62-63, MoveStep.java:3180-3182 -> 2 MP GET_UP)
    //    + free initial turn N->NE (0 MP) + 1 clear hex (1 MP) = 3 MP total.
    let hullDownSession = createMovementPhaseSession({
      optionalRules: ['tacops_hull_down'],
    });
    hullDownSession = applyInteractiveSessionMovement({
      session: hullDownSession,
      grid,
      movementByUnit: new Map([['u1', capability]]),
      unitId: 'u1',
      to: START,
      facing: Facing.North,
      movementType: MovementType.Walk,
      hullDownEntryAttempt: true,
    });
    hullDownSession = advanceToNextTurnMovement(
      hullDownSession,
      grid,
      capability,
    );
    const hullDownUnit = hullDownSession.currentState.units.u1;
    expect(hullDownUnit.hullDown).toBe(true);

    const hullDownPath: readonly IHexCoordinate[] = [START, NE(1)];
    const hullDownExitCost = getHullDownExitCost(
      hullDownUnit,
      capability,
      MovementType.Walk,
    );
    expect(hullDownExitCost).toBe(2);
    const hullDownTurnRules = groundTurnRulesForUnit(hullDownUnit, capability);
    const hullDownSearch = new TurnAwareGroundSearch({
      space: createPathSearchSpace(grid, START, 'walk', context),
      fromFacing: hullDownUnit.facing,
      maxCost: capability.walkMP - hullDownExitCost,
      turnRules: hullDownTurnRules,
      startsAfterStanding: true,
    });
    const hullDownSearchRoute = hullDownSearch.routeTo(NE(1), Facing.Northeast);
    const hullDownReachable = deriveMovementRangeHexForDestination(
      hullDownUnit,
      MovementType.Walk,
      grid,
      capability,
      NE(1),
    );
    const hullDownLeg = routeLeg({
      unitId: hullDownUnit.id,
      grid,
      from: { hex: START, facing: hullDownUnit.facing },
      to: NE(1),
      mode: MovementType.Walk,
      capability,
      currentHeat: 0,
      consumedMp: hullDownExitCost,
      startsMove: true,
      movementContext: context,
      turnRules: hullDownTurnRules,
      startsAfterStanding: true,
    });
    const hullDownValidation = validateMovement({
      grid,
      position: {
        unitId: hullDownUnit.id,
        coord: START,
        facing: hullDownUnit.facing,
        prone: false,
      },
      destination: NE(1),
      newFacing: Facing.Northeast,
      movementType: MovementType.Walk,
      capability,
      movementContext: context,
      turnRules: hullDownTurnRules,
      startsAfterStanding: true,
      reservedCost: hullDownExitCost,
    });
    const hullDownCommitValidation = validateCommittedMovement({
      grid,
      unit: hullDownUnit,
      to: NE(1),
      facing: Facing.Northeast,
      movementType: MovementType.Walk,
      capability,
      path: hullDownPath,
    });
    const hullDownCommitted = commitAndObserve({
      session: hullDownSession,
      grid,
      capability,
      to: NE(1),
      facing: Facing.Northeast,
      movementType: MovementType.Walk,
      path: hullDownPath,
    });

    expect(hullDownValidation).toMatchObject({ valid: true, mpCost: 3 });

    const hullDownAudit = auditMovementCalculation({
      grid,
      path: hullDownPath,
      movementType: 'walk',
      context,
      fromFacing: hullDownUnit.facing,
      toFacing: Facing.Northeast,
      turnRules: hullDownTurnRules,
      startsAfterStanding: true,
      reserved: { standing: hullDownExitCost, total: hullDownExitCost },
      observations: {
        search: observeTurnAwareSearchRoute(hullDownSearchRoute, {
          includesFinalFacing: true,
          includesReserved: false,
        }),
        reachable: hullDownReachable,
        preview: observeRouteLeg(hullDownLeg),
        validation: hullDownValidation,
        commitValidation: hullDownCommitValidation,
        committed: hullDownCommitted,
      },
    });
    expectZeroFindings(hullDownAudit);
    expect(hullDownAudit.totals).toEqual({
      hexes: 1,
      entryMp: 1,
      arrivalTurningMp: 0,
      finalFacingTurningMp: 0,
      totalTurningMp: 0,
      reservedMp: 2,
      arrivalTotalMp: 3,
      totalMp: 3,
    });
    expectExactStages(hullDownAudit, {
      'movement.step.1.subtotal': 1,
      'movement.step.1.turn': 0,
      'movement.step.1.total': 1,
      'movement.path.entry': 1,
      'movement.path.reserved': 2,
      'movement.path.arrival_mp': 3,
      'movement.path.mp': 3,
      'movement.handoff.search.mp': 1,
      'movement.handoff.reachable.reserved': 2,
      'movement.handoff.reachable.mp': 3,
      'movement.handoff.preview.mp': 1,
      'movement.handoff.validation.mp': 3,
      'movement.handoff.commit_validation.validator_disagreement': 0,
      'movement.handoff.commit_validation.mp': 3,
      'movement.handoff.committed.hexes_moved': 1,
      'movement.handoff.committed.mp': 3,
    });

    // 3. Prone stand-up clears `hasJustStood` after step 1 (MoveStep.java:575):
    // START -> step 1 [free initial turn] -> offset(1,1) [1 MP turn after first hex]
    // = 2 stand + 2 entry + 1 turn = 5 MP total.
    const proneTurnCapability: IMovementCapability = {
      walkMP: 5,
      runMP: 8,
      jumpMP: 0,
    };
    const proneTurnContext = movementCostContextForCapability(
      MovementType.Walk,
      proneTurnCapability,
    );
    const proneTurnRules5 = groundTurnRulesForUnit(
      proneUnit,
      proneTurnCapability,
    );
    const proneTurnStandingCost = getStandingCost(
      proneTurnCapability,
      'normal',
    );
    expect(proneTurnStandingCost).toBe(2);
    const proneTurnReachable = deriveMovementRangeHexForDestination(
      proneUnit,
      MovementType.Walk,
      grid,
      proneTurnCapability,
      offset(1, 1),
    );
    const proneTurnPath = proneTurnReachable!.path!;
    const proneTurnEndFacing = facingForPathEnd(
      proneTurnPath,
      proneUnit.facing,
    );
    const proneTurnValidation = validateMovement({
      grid,
      position: {
        unitId: proneUnit.id,
        coord: START,
        facing: proneUnit.facing,
        prone: true,
      },
      destination: offset(1, 1),
      newFacing: proneTurnEndFacing,
      movementType: MovementType.Walk,
      capability: proneTurnCapability,
      movementContext: proneTurnContext,
      turnRules: proneTurnRules5,
      startsAfterStanding: true,
      reservedCost: proneTurnStandingCost,
    });
    const proneTurnCommitValidation = validateCommittedMovement({
      grid,
      unit: proneUnit,
      to: offset(1, 1),
      facing: proneTurnEndFacing,
      movementType: MovementType.Walk,
      capability: proneTurnCapability,
      path: proneTurnPath,
    });
    const proneTurnCommit = commitAndObserve({
      session: proneSession,
      grid,
      capability: proneTurnCapability,
      to: offset(1, 1),
      facing: proneTurnEndFacing,
      movementType: MovementType.Walk,
      path: proneTurnPath,
      diceRoller: fixed2d6(12),
    });
    const proneTurnAudit = auditMovementCalculation({
      grid,
      path: proneTurnPath,
      movementType: 'walk',
      context: proneTurnContext,
      fromFacing: proneUnit.facing,
      toFacing: proneTurnEndFacing,
      turnRules: proneTurnRules5,
      startsAfterStanding: true,
      reserved: {
        standing: proneTurnStandingCost,
        total: proneTurnStandingCost,
      },
      observations: {
        reachable: proneTurnReachable,
        validation: proneTurnValidation,
        commitValidation: proneTurnCommitValidation,
        committed: proneTurnCommit,
      },
    });
    expectZeroFindings(proneTurnAudit);
    expect(proneTurnAudit.steps[0].turnMp).toBe(0);
    expect(proneTurnAudit.steps[1].turnMp).toBe(1);
    expect(proneTurnAudit.totals).toEqual({
      hexes: 2,
      entryMp: 2,
      arrivalTurningMp: 1,
      finalFacingTurningMp: 0,
      totalTurningMp: 1,
      reservedMp: 2,
      arrivalTotalMp: 5,
      totalMp: 5,
    });
    expectExactStages(proneTurnAudit, {
      'movement.step.1.turn': 0,
      'movement.step.1.total': 1,
      'movement.step.2.turn': 1,
      'movement.step.2.total': 2,
      'movement.path.entry': 2,
      'movement.path.turning.arrival': 1,
      'movement.path.turning.total': 1,
      'movement.path.reserved': 2,
      'movement.path.mp': 5,
      'movement.handoff.reachable.turning': 1,
      'movement.handoff.reachable.reserved': 2,
      'movement.handoff.reachable.mp': 5,
      'movement.handoff.validation.mp': 5,
      'movement.handoff.commit_validation.validator_disagreement': 0,
      'movement.handoff.commit_validation.mp': 5,
      'movement.handoff.committed.hexes_moved': 2,
      'movement.handoff.committed.mp': 5,
    });
  });

  it('resolves destination-only commitValidation and live commit via declared-facing cheapest path at 7 MP with zero findings', () => {
    const grid = twoCorridorGrid();
    const session = createMovementPhaseSession();
    const biped = session.currentState.units.u1;
    const capability: IMovementCapability = { walkMP: 7, runMP: 11, jumpMP: 0 };
    const destination = S(2);
    const toFacing = Facing.South;
    const context = movementCostContextForCapability(
      MovementType.Walk,
      capability,
    );
    const turnRules = groundTurnRulesForUnit(biped, capability);

    // Pinned MegaMek (MovePathFinder.java:55, ShortestPathFinder.java:100-106,
    // MovePathMPCostComparator.java:46-48, TurnStep.java:77-79):
    // Arrival-facing: ROUTE_E (3 entry + 4 turns = 7 MP) ties ROUTE_S (4 entry + 3 turns = 7 MP).
    // With declared final facing South: ROUTE_S costs 4 entry + 3 turns + 0 final = 7 MP <= Walk 7,
    // whereas ROUTE_E + SW->S costs 8 MP > Walk 7.
    const search = new TurnAwareGroundSearch({
      space: createPathSearchSpace(grid, START, 'walk', context),
      fromFacing: biped.facing,
      maxCost: capability.walkMP,
      turnRules,
    });
    const searchRoute = search.routeTo(destination, toFacing);
    const planned = planMovement({
      grid,
      position: {
        unitId: biped.id,
        coord: START,
        facing: biped.facing,
        prone: false,
      },
      destination,
      newFacing: toFacing,
      movementType: MovementType.Walk,
      capability,
      movementContext: context,
      turnRules,
    });
    const groundPathMpCost = calculateGroundPathMpCost(
      grid,
      ROUTE_S,
      'walk',
      biped.facing,
      toFacing,
      context,
      { turnRules },
    );
    const destinationOnlyCommit = validateCommittedMovement({
      grid,
      unit: biped,
      to: destination,
      facing: toFacing,
      movementType: MovementType.Walk,
      capability,
    });
    const liveCommit = commitAndObserve({
      session,
      grid,
      capability,
      to: destination,
      facing: toFacing,
      movementType: MovementType.Walk,
    });

    expect(planned).toMatchObject({ valid: true, mpCost: 7, path: ROUTE_S });
    expect(destinationOnlyCommit).toMatchObject({
      valid: true,
      mpCost: 7,
      path: ROUTE_S,
    });
    expect(liveCommit).toMatchObject({
      valid: true,
      mpUsed: 7,
      path: ROUTE_S,
      hexesMoved: 2,
    });

    const audit = auditMovementCalculation({
      grid,
      path: ROUTE_S,
      movementType: 'walk',
      context,
      fromFacing: biped.facing,
      toFacing,
      turnRules,
      reserved: 0,
      observations: {
        search: observeTurnAwareSearchRoute(searchRoute, {
          includesFinalFacing: true,
        }),
        validation: { ...planned, groundPathMpCost },
        commitValidation: destinationOnlyCommit,
        committed: liveCommit,
      },
    });

    expectZeroFindings(audit);
    expect(audit.totals).toEqual({
      hexes: 2,
      entryMp: 4,
      arrivalTurningMp: 3,
      finalFacingTurningMp: 0,
      totalTurningMp: 3,
      reservedMp: 0,
      arrivalTotalMp: 7,
      totalMp: 7,
    });
    expectExactStages(audit, {
      'movement.step.1.base': 1,
      'movement.step.1.terrain': 0,
      'movement.step.1.elevation': 1,
      'movement.step.1.subtotal': 2,
      'movement.step.1.turn': 3,
      'movement.step.1.total': 5,
      'movement.step.2.base': 1,
      'movement.step.2.terrain': 0,
      'movement.step.2.elevation': 1,
      'movement.step.2.subtotal': 2,
      'movement.step.2.turn': 0,
      'movement.step.2.total': 2,
      'movement.path.hexes': 2,
      'movement.path.entry': 4,
      'movement.path.turning.arrival': 3,
      'movement.path.turning.final_facing': 0,
      'movement.path.turning.total': 3,
      'movement.path.reserved': 0,
      'movement.path.arrival_mp': 7,
      'movement.path.mp': 7,
      'movement.handoff.search.steps': 2,
      'movement.handoff.search.path_mismatch': 0,
      'movement.handoff.search.mp': 7,
      'movement.handoff.validation.ground_path_mp': 7,
      'movement.handoff.validation.steps': 2,
      'movement.handoff.validation.path_mismatch': 0,
      'movement.handoff.validation.mp': 7,
      'movement.handoff.commit_validation.steps': 2,
      'movement.handoff.commit_validation.path_mismatch': 0,
      'movement.handoff.commit_validation.validator_disagreement': 0,
      'movement.handoff.commit_validation.mp': 7,
      'movement.handoff.committed.steps': 2,
      'movement.handoff.committed.path_mismatch': 0,
      'movement.handoff.committed.hexes_moved': 2,
      'movement.handoff.committed.mp': 7,
    });

    // Also at Walk 8 (where ROUTE_E at 8 MP is legal), destination-only commit
    // still selects the strictly cheaper 7 MP declared-facing ROUTE_S (`MovePathMPCostComparator.java:46-48`).
    const walk8Cap: IMovementCapability = { walkMP: 8, runMP: 12, jumpMP: 0 };
    const walk8Commit = validateCommittedMovement({
      grid,
      unit: biped,
      to: destination,
      facing: toFacing,
      movementType: MovementType.Walk,
      capability: walk8Cap,
    });
    expect(walk8Commit).toMatchObject({
      valid: true,
      mpCost: 7,
      path: ROUTE_S,
    });
    const walk8Audit = auditMovementCalculation({
      grid,
      path: ROUTE_S,
      movementType: 'walk',
      context: movementCostContextForCapability(MovementType.Walk, walk8Cap),
      fromFacing: biped.facing,
      toFacing,
      turnRules: groundTurnRulesForUnit(biped, walk8Cap),
      reserved: 0,
      observations: {
        commitValidation: walk8Commit,
      },
    });
    expectZeroFindings(walk8Audit);
    expectExactStages(walk8Audit, {
      'movement.handoff.commit_validation.steps': 2,
      'movement.handoff.commit_validation.path_mismatch': 0,
      'movement.handoff.commit_validation.validator_disagreement': 0,
      'movement.handoff.commit_validation.mp': 7,
    });
  });

  it('prices Run first-step Depth-1 water entry at 2 MP across all stages with zero findings and still blocks step 2+', () => {
    // Pinned MegaMek (MoveStep.java:3293,3443-3460,4091-4103):
    // Step 1 (`isFirstStep === true`) Run into Depth 1 water is legal: 1 base + 1 wading water = 2 MP.
    const grid = setHex(createHexGrid({ radius: 10 }), N(1), WATER_1);
    const session = createMovementPhaseSession();
    const unit = session.currentState.units.u1;
    const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };
    const path: readonly IHexCoordinate[] = [START, N(1)];
    const context = movementCostContextForCapability(
      MovementType.Run,
      capability,
    );
    const turnRules = groundTurnRulesForUnit(unit, capability);

    const search = new TurnAwareGroundSearch({
      space: createPathSearchSpace(grid, START, 'run', context),
      fromFacing: unit.facing,
      maxCost: capability.runMP,
      turnRules,
    });
    const searchRoute = search.routeTo(N(1), Facing.North);
    const reachable = deriveMovementRangeHexForDestination(
      unit,
      MovementType.Run,
      grid,
      capability,
      N(1),
    );
    const leg = routeLeg({
      unitId: unit.id,
      grid,
      from: { hex: START, facing: unit.facing },
      to: N(1),
      mode: MovementType.Run,
      capability,
      currentHeat: 0,
      consumedMp: 0,
      startsMove: true,
      movementContext: context,
      turnRules,
    });
    const validation = validateMovement({
      grid,
      position: {
        unitId: unit.id,
        coord: START,
        facing: unit.facing,
        prone: false,
      },
      destination: N(1),
      newFacing: Facing.North,
      movementType: MovementType.Run,
      capability,
      movementContext: context,
      turnRules,
    });
    const groundPathMpCost = calculateGroundPathMpCost(
      grid,
      path,
      'run',
      unit.facing,
      Facing.North,
      context,
      { turnRules },
    );
    const commitValidation = validateCommittedMovement({
      grid,
      unit,
      to: N(1),
      facing: Facing.North,
      movementType: MovementType.Run,
      capability,
      path,
    });
    const committed = commitAndObserve({
      session,
      grid,
      capability,
      to: N(1),
      facing: Facing.North,
      movementType: MovementType.Run,
      path,
    });

    expect(groundPathMpCost).toBe(2);
    expect(validation).toMatchObject({ valid: true, mpCost: 2 });
    expect(commitValidation).toMatchObject({ valid: true, mpCost: 2 });
    expect(leg).toMatchObject({ mpCost: 2, path: [N(1)] });

    const audit = auditMovementCalculation({
      grid,
      path,
      movementType: 'run',
      context,
      fromFacing: unit.facing,
      toFacing: Facing.North,
      turnRules,
      reserved: 0,
      observations: {
        search: observeTurnAwareSearchRoute(searchRoute, {
          includesFinalFacing: true,
        }),
        reachable,
        preview: observeRouteLeg(leg),
        validation: { ...validation, groundPathMpCost },
        commitValidation,
        committed,
      },
    });

    expectZeroFindings(audit);
    expect(audit.totals).toEqual({
      hexes: 1,
      entryMp: 2,
      arrivalTurningMp: 0,
      finalFacingTurningMp: 0,
      totalTurningMp: 0,
      reservedMp: 0,
      arrivalTotalMp: 2,
      totalMp: 2,
    });
    expectExactStages(audit, {
      'movement.step.1.base': 1,
      'movement.step.1.terrain': 1,
      'movement.step.1.elevation': 0,
      'movement.step.1.subtotal': 2,
      'movement.step.1.turn': 0,
      'movement.step.1.total': 2,
      'movement.path.hexes': 1,
      'movement.path.entry': 2,
      'movement.path.turning.arrival': 0,
      'movement.path.turning.final_facing': 0,
      'movement.path.turning.total': 0,
      'movement.path.reserved': 0,
      'movement.path.arrival_mp': 2,
      'movement.path.mp': 2,
      'movement.handoff.search.steps': 1,
      'movement.handoff.search.path_mismatch': 0,
      'movement.handoff.search.mp': 2,
      'movement.handoff.reachable.steps': 1,
      'movement.handoff.reachable.path_mismatch': 0,
      'movement.handoff.reachable.final_step_terrain': 1,
      'movement.handoff.reachable.final_step_elevation': 0,
      'movement.handoff.reachable.turning': 0,
      'movement.handoff.reachable.mp': 2,
      'movement.handoff.preview.steps': 1,
      'movement.handoff.preview.path_mismatch': 0,
      'movement.handoff.preview.mp': 2,
      'movement.handoff.validation.ground_path_mp': 2,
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

    // Native rule boundary (`MoveStep.java:4091-4103`, `!isFirstStep()`):
    // Step 2 Run into Depth 1 water remains blocked across every production surface.
    const step2WaterGrid = setHex(createHexGrid({ radius: 10 }), N(2), WATER_1);
    const step2Path: readonly IHexCoordinate[] = [START, N(1), N(2)];
    expect(
      calculateGroundPathMpCost(
        step2WaterGrid,
        step2Path,
        'run',
        unit.facing,
        Facing.North,
        context,
        { turnRules },
      ),
    ).toBe(Infinity);
    expect(
      validateMovement({
        grid: step2WaterGrid,
        position: {
          unitId: unit.id,
          coord: START,
          facing: unit.facing,
          prone: false,
        },
        destination: N(2),
        newFacing: Facing.North,
        movementType: MovementType.Run,
        capability,
        movementContext: context,
        turnRules,
      }).valid,
    ).toBe(false);
    expect(
      routeLeg({
        unitId: unit.id,
        grid: step2WaterGrid,
        from: { hex: START, facing: unit.facing },
        to: N(2),
        mode: MovementType.Run,
        capability,
        currentHeat: 0,
        consumedMp: 0,
        startsMove: true,
        movementContext: context,
        turnRules,
      }),
    ).toBeNull();
    expect(
      deriveMovementRangeHexForDestination(
        unit,
        MovementType.Run,
        step2WaterGrid,
        capability,
        N(2),
      )?.reachable,
    ).toBe(false);
    expect(
      validateCommittedMovement({
        grid: step2WaterGrid,
        unit,
        to: N(2),
        facing: Facing.North,
        movementType: MovementType.Run,
        capability,
        path: step2Path,
      }).valid,
    ).toBe(false);
  });

  it('prices Jump movement without ground turning across reachable, preview, validation, commitValidation and live commit at 2 MP with zero findings', () => {
    // Pinned MegaMek (MoveStep.java:757-760,3293,3310,3381-3384; TurnStep.java:77):
    // 2-hex straight-line jump START->S(2) rotating North->South costs 2 MP (0 terrain/elevation/turning).
    const grid = createHexGrid({ radius: 10 });
    const session = createMovementPhaseSession();
    const unit = session.currentState.units.u1;
    const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 6 };
    const destination = S(2);
    const path: readonly IHexCoordinate[] = [START, destination];
    const context = movementCostContextForCapability(
      MovementType.Jump,
      capability,
    );

    const reachable = deriveMovementRangeHexForDestination(
      unit,
      MovementType.Jump,
      grid,
      capability,
      destination,
    );
    const jumpLeg = routeLeg({
      unitId: unit.id,
      grid,
      from: { hex: START, facing: unit.facing },
      to: destination,
      mode: MovementType.Jump,
      capability,
      currentHeat: 0,
      consumedMp: 0,
      startsMove: true,
      movementContext: context,
    });
    const validation = validateMovement({
      grid,
      position: {
        unitId: unit.id,
        coord: START,
        facing: unit.facing,
        prone: false,
      },
      destination,
      newFacing: Facing.South,
      movementType: MovementType.Jump,
      capability,
      movementContext: context,
    });
    const commitValidation = validateCommittedMovement({
      grid,
      unit,
      to: destination,
      facing: Facing.South,
      movementType: MovementType.Jump,
      capability,
      path,
    });
    const committed = commitAndObserve({
      session,
      grid,
      capability,
      to: destination,
      facing: Facing.South,
      movementType: MovementType.Jump,
      path,
    });

    expect(jumpLeg).toMatchObject({
      mpCost: 2,
      path: [S(1), S(2)],
      to: { hex: destination, facingChange: 0 },
    });

    const audit = auditMovementCalculation({
      grid,
      path,
      movementType: 'jump',
      context,
      fromFacing: unit.facing,
      toFacing: Facing.South,
      reserved: 0,
      observations: {
        reachable,
        preview: observeRouteLeg(jumpLeg),
        validation,
        commitValidation,
        committed,
      },
    });

    expectZeroFindings(audit);
    expect(audit.totals).toEqual({
      hexes: 2,
      entryMp: 2,
      arrivalTurningMp: 0,
      finalFacingTurningMp: 0,
      totalTurningMp: 0,
      reservedMp: 0,
      arrivalTotalMp: 2,
      totalMp: 2,
    });
    expectExactStages(audit, {
      'movement.jump.distance': 2,
      'movement.jump.terrain': 0,
      'movement.jump.elevation': 0,
      'movement.jump.turning': 0,
      'movement.path.reserved': 0,
      'movement.path.mp': 2,
      'movement.handoff.reachable.steps': 2,
      'movement.handoff.reachable.mp': 2,
      'movement.handoff.preview.steps': 2,
      'movement.handoff.preview.mp': 2,
      'movement.handoff.validation.mp': 2,
      'movement.handoff.commit_validation.steps': 2,
      'movement.handoff.commit_validation.validator_disagreement': 0,
      'movement.handoff.commit_validation.mp': 2,
      'movement.handoff.committed.steps': 2,
      'movement.handoff.committed.hexes_moved': 2,
      'movement.handoff.committed.mp': 2,
    });

    // Jumping over woods and elevation still costs straight-line distance (2 MP),
    // with 0 terrain/elevation/turning (`MoveStep.java:757-760,3293,3310,3381-3384`, `TurnStep.java:77`).
    const roughHillGrid = setHex(
      setHex(createHexGrid({ radius: 10 }), N(1), LIGHT_WOODS, 1),
      N(2),
      ROUGH,
      2,
    );
    const jumpHillPath: readonly IHexCoordinate[] = [START, N(2)];
    const jumpHillSession = createMovementPhaseSession();
    const jumpHillUnit = jumpHillSession.currentState.units.u1;
    const jumpHillReachable = deriveMovementRangeHexForDestination(
      jumpHillUnit,
      MovementType.Jump,
      roughHillGrid,
      capability,
      N(2),
    );
    const jumpHillLeg = routeLeg({
      unitId: jumpHillUnit.id,
      grid: roughHillGrid,
      from: { hex: START, facing: jumpHillUnit.facing },
      to: N(2),
      mode: MovementType.Jump,
      capability,
      currentHeat: 0,
      consumedMp: 0,
      startsMove: true,
      movementContext: context,
    });
    const jumpHillValidation = validateMovement({
      grid: roughHillGrid,
      position: {
        unitId: jumpHillUnit.id,
        coord: START,
        facing: jumpHillUnit.facing,
        prone: false,
      },
      destination: N(2),
      newFacing: Facing.South,
      movementType: MovementType.Jump,
      capability,
      movementContext: context,
    });
    const jumpHillCommitValidation = validateCommittedMovement({
      grid: roughHillGrid,
      unit: jumpHillUnit,
      to: N(2),
      facing: Facing.South,
      movementType: MovementType.Jump,
      capability,
      path: jumpHillPath,
    });
    const jumpHillCommitted = commitAndObserve({
      session: jumpHillSession,
      grid: roughHillGrid,
      capability,
      to: N(2),
      facing: Facing.South,
      movementType: MovementType.Jump,
      path: jumpHillPath,
    });
    const jumpHillAudit = auditMovementCalculation({
      grid: roughHillGrid,
      path: jumpHillPath,
      movementType: 'jump',
      context,
      fromFacing: jumpHillUnit.facing,
      toFacing: Facing.South,
      reserved: 0,
      observations: {
        reachable: jumpHillReachable,
        preview: observeRouteLeg(jumpHillLeg),
        validation: jumpHillValidation,
        commitValidation: jumpHillCommitValidation,
        committed: jumpHillCommitted,
      },
    });
    expectZeroFindings(jumpHillAudit);
    expectExactStages(jumpHillAudit, {
      'movement.jump.distance': 2,
      'movement.jump.terrain': 0,
      'movement.jump.elevation': 0,
      'movement.jump.turning': 0,
      'movement.path.mp': 2,
      'movement.handoff.reachable.mp': 2,
      'movement.handoff.preview.mp': 2,
      'movement.handoff.validation.mp': 2,
      'movement.handoff.commit_validation.mp': 2,
      'movement.handoff.committed.mp': 2,
    });
  });

  it('detects earliest handoff, step-level and component-level cancellations, and unsupported or missing stages without guessing', () => {
    let grid = createHexGrid({ radius: 10 });
    grid = setHex(grid, N(1), LIGHT_WOODS, 0);
    grid = setHex(grid, N(2), '', 1);
    const path: readonly IHexCoordinate[] = [START, N(1), N(2)];
    const session = createMovementPhaseSession();
    const unit = session.currentState.units.u1;
    const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };
    const reachable = deriveMovementRangeHexForDestination(
      unit,
      MovementType.Walk,
      grid,
      capability,
      N(2),
    );

    const stepCancellationAudit = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
      observations: {
        steps: [{ mpCost: 3 }, { mpCost: 1 }],
        reachable,
      },
    });
    expect(stepCancellationAudit.earliestFinding?.id).toBe(
      'movement.step.1.observed',
    );
    expect(stepCancellationAudit.earliestHandoff).toBe('step');
    expect(stepCancellationAudit.cancellations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          aggregateStageId: 'movement.handoff.reachable.mp',
          earliestStageId: 'movement.step.1.observed',
          stageIds: ['movement.step.1.observed', 'movement.step.2.observed'],
          netDelta: 0,
          grossDelta: 2,
        }),
      ]),
    );

    const componentCancellationAudit = auditMovementCalculation({
      grid,
      path,
      movementType: 'walk',
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
      observations: {
        reachable: {
          ...reachable!,
          terrainCost: 1,
          elevationCost: 0,
        },
      },
    });
    expect(componentCancellationAudit.earliestHandoff).toBe('reachable');
    expect(componentCancellationAudit.cancellations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          aggregateStageId: 'movement.handoff.reachable.mp',
          earliestStageId: 'movement.handoff.reachable.final_step_terrain',
          netDelta: 0,
          grossDelta: 2,
        }),
      ]),
    );

    const railAudit = auditMovementCalculation({
      grid,
      path: [START, N(1)],
      movementType: 'rail',
      fromFacing: null,
      toFacing: null,
      reserved: null,
      observations: {
        search: null,
        reachable: null,
        preview: {
          supported: false,
          includesFinalFacing: false,
          includesReserved: false,
          reason: 'Rail terrain is not represented',
        },
      },
    });
    expect(railAudit.earliestFinding).toMatchObject({
      id: 'movement.step.1.subtotal',
      status: 'invalid',
      reason: 'Rail movement requires rail terrain',
    });
    expect(
      railAudit.unsupportedOrMissingStages.map((stage) => stage.id),
    ).toEqual(
      expect.arrayContaining([
        'movement.step.1.subtotal',
        'movement.step.1.turn',
        'movement.path.entry',
        'movement.path.turning.arrival',
        'movement.path.reserved',
        'movement.handoff.search.mp',
        'movement.handoff.reachable.mp',
        'movement.handoff.preview.mp',
      ]),
    );

    const restored = JSON.parse(JSON.stringify(railAudit));
    expect(restored.earliestFinding.status).toBe('invalid');
    expect(restored.summary.findings).toBe(railAudit.summary.findings);
  });

  it('handles empty paths, non-adjacent ground steps, and never mutates frozen inputs', () => {
    const grid = createHexGrid({ radius: 10 });
    const emptyAudit = auditMovementCalculation({
      grid,
      path: [],
      movementType: 'walk',
    });
    expect(emptyAudit.summary.stages).toBeGreaterThan(0);
    expect(emptyAudit.earliestFinding).toMatchObject({
      id: 'movement.path.hexes',
      status: 'missing',
    });

    const nonAdjacentAudit = auditMovementCalculation({
      grid,
      path: [START, N(2)],
      movementType: 'walk',
      fromFacing: Facing.North,
      toFacing: Facing.North,
    });
    expect(nonAdjacentAudit.earliestFinding).toMatchObject({
      id: 'movement.step.1.adjacency',
      status: 'different',
      expected: 1,
      actual: 2,
    });
    expect(
      nonAdjacentAudit.stages.find(
        (stage) => stage.id === 'movement.step.1.turn',
      )?.status,
    ).toBe('missing');

    const frozenPath = Object.freeze([
      Object.freeze({ ...START }),
      Object.freeze({ ...N(1) }),
    ]);
    const frozenContext = Object.freeze({
      declaredMovementType: MovementType.Walk,
    });
    const frozenAudit = auditMovementCalculation({
      grid,
      path: frozenPath,
      movementType: 'walk',
      context: frozenContext,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      reserved: 0,
    });
    expect(frozenAudit.summary.findings).toBe(0);
    expect(facingForPathEnd(frozenPath, Facing.North)).toBe(Facing.North);
  });
});
