/**
 * Focused regression tests for movement-fact preservation across:
 * 1. `packages/engine/src/utils/gameplay/gameSessionMovementTerrain.ts` (independent terrain &
 *    running-with-damage PSR decomposition vs pre-commit pricing), and
 * 2. `packages/engine/src/utils/gameplay/movement/commitValidation.ts` (`buildMovementEventPath`
 *    fallback reconstruction).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` references:
 * - `megamek/src/megamek/common/units/Entity.java:9615-9639` (WiGE water-entry exemption)
 * - `megamek/src/megamek/common/moves/MoveStep.java:938-959,4091-4103` (first/later water run)
 * - `megamek/src/megamek/common/moves/GetUpStep.java:61-64` & `TurnStep.java:76-96`
 *   (stand-up cost, `hasJustStood` free turns, BA/infantry free turns, tripod turns)
 * - `megamek/src/megamek/common/moves/LateralStep.java:50-67` (lateral shift)
 */

import { beforeEach, describe, expect, it } from '@jest/globals';

jest.mock('@/utils/gameplay/movement/eventPathDecomposition', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/movement/eventPathDecomposition')
  >('@/utils/gameplay/movement/eventPathDecomposition');
  return {
    ...actual,
    decomposeMovementSteps: jest.fn(actual.decomposeMovementSteps),
  };
});

jest.mock('@/utils/gameplay/movement/eventPath', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/movement/eventPath')
  >('@/utils/gameplay/movement/eventPath');
  return {
    ...actual,
    buildMovementEventPath: jest.fn(actual.buildMovementEventPath),
  };
});

jest.mock('@/utils/gameplay/movement/pathfinding', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/movement/pathfinding')
  >('@/utils/gameplay/movement/pathfinding');
  return {
    ...actual,
    findPath: jest.fn(actual.findPath),
  };
});

import {
  AXIAL_DIRECTION_DELTAS,
  type Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  PSRTrigger,
  type IEnvironmentalConditions,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IHex,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IPSRTriggeredPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { DEFAULT_ENVIRONMENTAL_CONDITIONS } from '@/utils/gameplay/environmentalModifiers';
import {
  createRuntimeMovementStateChangedEvent,
  createUnitFellEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  appendEvent,
  attemptStandUp,
  createGameSession,
  declareMovement,
  startGame,
} from '@/utils/gameplay/gameSession';
import {
  appendInteractiveMovementTerrainEffects,
  buildInteractiveMovementTerrainEvents,
} from '@/utils/gameplay/gameSessionMovementTerrain';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/gameState/initialization';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import { buildMovementEventPath } from '@/utils/gameplay/movement/eventPath';
import { decomposeMovementSteps } from '@/utils/gameplay/movement/eventPathDecomposition';
import { findPath } from '@/utils/gameplay/movement/pathfinding';

const WATER_1 = JSON.stringify([{ type: TerrainType.Water, level: 1 }]);
const WATER_2 = JSON.stringify([{ type: TerrainType.Water, level: 2 }]);

const decomposeMock = decomposeMovementSteps as jest.MockedFunction<
  typeof decomposeMovementSteps
>;
const buildMovementEventPathMock =
  buildMovementEventPath as jest.MockedFunction<typeof buildMovementEventPath>;
const findPathMock = findPath as jest.MockedFunction<typeof findPath>;

function makeGrid(terrain: Readonly<Record<string, string>> = {}): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -8; q <= 8; q++) {
    for (let r = -8; r <= 8; r++) {
      const key = `${q},${r}`;
      hexes.set(key, {
        coord: { q, r },
        occupantId: null,
        terrain: terrain[key] ?? TerrainType.Clear,
        elevation: 0,
      });
    }
  }
  return { config: { radius: 8 }, hexes };
}

function stepInDirection(
  origin: IHexCoordinate,
  direction: Facing,
): IHexCoordinate {
  const delta = AXIAL_DIRECTION_DELTAS[direction];
  return { q: origin.q + delta.q, r: origin.r + delta.r };
}

function lateralRightOf(
  origin: IHexCoordinate,
  facing: Facing,
): IHexCoordinate {
  return stepInDirection(origin, ((facing + 1) % 6) as Facing);
}

function makeUnit(
  id: string,
  side: GameSide,
  overrides: Partial<IGameUnit> = {},
): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
    ...overrides,
  };
}

function sessionAtMovement(
  options: {
    readonly unit?: Partial<IGameUnit>;
    readonly optionalRules?: readonly string[];
    readonly environmentalConditions?: IEnvironmentalConditions;
  } = {},
): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [...(options.optionalRules ?? [])],
      ...(options.environmentalConditions
        ? { environmentalConditions: options.environmentalConditions }
        : {}),
    },
    [
      makeUnit('m1', GameSide.Player, options.unit),
      makeUnit('opp', GameSide.Opponent),
    ],
  );
  session = startGame(session, GameSide.Player);
  session = advancePhase(session);
  return session;
}

function makeProne(session: IGameSession, unitId: string): IGameSession {
  return appendEvent(
    session,
    createUnitFellEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      GamePhase.Movement,
      unitId,
      0,
      0,
      session.currentState.units[unitId].facing,
      'test fall',
    ),
  );
}

function fixed2d6(total: number) {
  return () => ({
    dice: total >= 7 ? ([6, total - 6] as const) : ([1, total - 1] as const),
    total,
    isSnakeEyes: total === 2,
    isBoxcars: total === 12,
  });
}

function psrRecords(events: readonly IGameEvent[]) {
  return events
    .filter((event) => event.type === GameEventType.PSRTriggered)
    .map((event) => {
      const payload = event.payload as IPSRTriggeredPayload;
      return {
        reasonCode: payload.reasonCode,
        additionalModifier: payload.additionalModifier,
        triggerSource: payload.triggerSource,
      };
    });
}

beforeEach(() => {
  decomposeMock.mockClear();
  buildMovementEventPathMock.mockClear();
  findPathMock.mockClear();
});

describe('gameSessionMovementTerrain preserves movement facts during decomposition and PSR planning', () => {
  it('T1: preserves optionalRules (playtest2) so Depth-2 water walk is not misclassified as lateral and keeps EnteringWater PSR', () => {
    let session = sessionAtMovement({ optionalRules: ['playtest2'] });
    const unit = session.currentState.units.m1;
    const from = unit.position;
    const facing = unit.facing;
    const target = lateralRightOf(from, facing);
    const grid = makeGrid({ [coordToKey(target)]: WATER_2 });
    const capability: IMovementCapability = { walkMP: 6, runMP: 9, jumpMP: 0 };

    // Pre-commit charges 1 (turn) + 3 (playtest2 depth-2 water) + 1 (turn) = 5 MP.
    // Without optionalRules, standard depth-2 water lateral cost is 4 + 1 = 5 MP -> false lateral!
    const preCommit = validateCommittedMovement({
      grid,
      unit,
      to: target,
      facing,
      movementType: MovementType.Walk,
      capability,
      path: [from, target],
      optionalRules: session.config.optionalRules,
    });
    expect(preCommit).toMatchObject({ valid: true, mpCost: 5 });

    session = declareMovement(
      session,
      'm1',
      from,
      target,
      facing,
      MovementType.Walk,
      5,
      1,
      [from, target],
    );
    const beforeTerrain = session.events.length;
    const afterTerrain = appendInteractiveMovementTerrainEffects(session, {
      grid,
      unitId: 'm1',
      fromFacing: facing,
      capability,
      d6Roller: () => 1,
    });

    expect(psrRecords(afterTerrain.events.slice(beforeTerrain))).toEqual([
      {
        reasonCode: PSRTrigger.EnteringWater,
        additionalModifier: 0,
        triggerSource: 'movement-step:1',
      },
    ]);
  });

  it('T2: preserves pilotAbilities (tm_mountaineer) so rubble run is not misclassified as lateral and keeps both RunningDamagedGyro and EnteringRubble PSRs', () => {
    const session = sessionAtMovement({
      unit: { abilities: ['tm_mountaineer'] },
    });
    const baseUnit = session.currentState.units.m1;
    const damagedMover = {
      ...baseUnit,
      componentDamage: {
        ...(baseUnit.componentDamage ?? DEFAULT_COMPONENT_DAMAGE),
        gyroHits: 1,
        engineHits: 0,
        sensorHits: 0,
      },
    };
    const from = baseUnit.position;
    const facing = baseUnit.facing;
    const target = lateralRightOf(from, facing);
    const grid = makeGrid({ [coordToKey(target)]: TerrainType.Rubble });
    const capability: IMovementCapability = { walkMP: 6, runMP: 9, jumpMP: 0 };

    // Pre-commit charges 1 (turn) + 1 (rubble - 1 mountaineer) + 1 (turn) = 3 MP.
    // Without pilotAbilities, rubble lateral cost is 2 + 1 = 3 MP -> false lateral!
    const preCommit = validateCommittedMovement({
      grid,
      unit: damagedMover,
      to: target,
      facing,
      movementType: MovementType.Run,
      capability,
      path: [from, target],
    });
    expect(preCommit).toMatchObject({ valid: true, mpCost: 3 });

    const declared: IMovementDeclaredPayload = {
      unitId: 'm1',
      from,
      to: target,
      facing,
      movementType: MovementType.Run,
      mpUsed: 3,
      heatGenerated: 2,
      path: [from, target],
    };
    const events = buildInteractiveMovementTerrainEvents(
      session,
      {
        grid,
        declared,
        fromFacing: facing,
        mover: damagedMover,
        capability,
      },
      session.events.length,
    );

    expect(psrRecords(events)).toEqual([
      {
        reasonCode: PSRTrigger.RunningDamagedGyro,
        additionalModifier: 0,
        triggerSource: 'movement-step:2',
      },
      {
        reasonCode: PSRTrigger.EnteringRubble,
        additionalModifier: 0,
        triggerSource: 'movement-step:1',
      },
    ]);
  });

  it('T3: preserves source capability waterCapability (frogmanSpecialist) so Depth-2 water walk keeps EnteringWater PSR', () => {
    let session = sessionAtMovement();
    const unit = session.currentState.units.m1;
    const from = unit.position;
    const facing = unit.facing;
    const target = lateralRightOf(from, facing);
    const grid = makeGrid({ [coordToKey(target)]: WATER_2 });
    const capability: IMovementCapability = {
      walkMP: 6,
      runMP: 9,
      jumpMP: 0,
      waterCapability: { frogmanSpecialist: true },
    };

    // Pre-commit charges 1 (turn) + 3 (frogman depth-2 water) + 1 (turn) = 5 MP.
    const preCommit = validateCommittedMovement({
      grid,
      unit,
      to: target,
      facing,
      movementType: MovementType.Walk,
      capability,
      path: [from, target],
    });
    expect(preCommit).toMatchObject({ valid: true, mpCost: 5 });

    session = declareMovement(
      session,
      'm1',
      from,
      target,
      facing,
      MovementType.Walk,
      5,
      1,
      [from, target],
    );
    const beforeTerrain = session.events.length;
    const afterTerrain = appendInteractiveMovementTerrainEffects(session, {
      grid,
      unitId: 'm1',
      fromFacing: facing,
      capability,
      d6Roller: () => 1,
    });

    expect(psrRecords(afterTerrain.events.slice(beforeTerrain))).toEqual([
      {
        reasonCode: PSRTrigger.EnteringWater,
        additionalModifier: 0,
        triggerSource: 'movement-step:1',
      },
    ]);
  });

  it('T4: resolves runtime movement capability for LAM AirMek (wige) so water crossing does not emit a spurious EnteringWater PSR', () => {
    let session = sessionAtMovement();
    session = appendEvent(
      session,
      createRuntimeMovementStateChangedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'm1',
        { source: 'conversion_action', conversionMode: 'airmek' },
      ),
    );
    const unit = session.currentState.units.m1;
    const from = unit.position;
    const facing = unit.facing;
    const ahead = stepInDirection(from, facing);
    const grid = makeGrid({ [coordToKey(ahead)]: WATER_1 });
    // Raw base capability before runtime conversion resolution: movementMode is 'walk'.
    const rawLamCapability: IMovementCapability = {
      walkMP: 5,
      runMP: 8,
      jumpMP: 5,
      movementMode: 'walk',
      unitHeightProfile: { kind: 'lam', standingHeight: 2 },
    };

    session = declareMovement(
      session,
      'm1',
      from,
      ahead,
      facing,
      MovementType.Walk,
      1,
      1,
      [from, ahead],
    );
    const beforeTerrain = session.events.length;
    const afterTerrain = appendInteractiveMovementTerrainEffects(session, {
      grid,
      unitId: 'm1',
      fromFacing: facing,
      capability: rawLamCapability,
      d6Roller: () => 1,
    });

    expect(psrRecords(afterTerrain.events.slice(beforeTerrain))).toEqual([]);
  });

  it('T5: preserves environmentalConditions (pitch black) so a Maneuvering Ace running lateral shift on pavement emits no phantom Skidding PSRs', () => {
    const env: IEnvironmentalConditions = {
      ...DEFAULT_ENVIRONMENTAL_CONDITIONS,
      light: 'pitch_black',
    };
    let session = sessionAtMovement({
      unit: { abilities: ['maneuvering_ace'] },
      environmentalConditions: env,
    });
    const unit = session.currentState.units.m1;
    const from = unit.position;
    const facing = unit.facing;
    const target = lateralRightOf(from, facing);
    const grid = makeGrid({
      [coordToKey(from)]: TerrainType.Pavement,
      [coordToKey(target)]: TerrainType.Pavement,
    });
    const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };

    // Maneuvering Ace biped lateral shift, which no searchlight helps: 1 (base) + 3 (pitch black) + 1 (shift) = 5 MP.
    session = declareMovement(
      session,
      'm1',
      from,
      target,
      facing,
      MovementType.Run,
      5,
      2,
      [from, target],
    );
    const beforeTerrain = session.events.length;
    const afterTerrain = appendInteractiveMovementTerrainEffects(session, {
      grid,
      unitId: 'm1',
      fromFacing: facing,
      capability,
      d6Roller: () => 1,
    });

    expect(psrRecords(afterTerrain.events.slice(beforeTerrain))).toEqual([]);
  });

  it('T6: preserves first-step context (isFirstStep: true) so a Maneuvering Ace step-1 Run lateral shift from pavement into water emits no phantom Skidding PSR', () => {
    let session = sessionAtMovement({
      unit: { abilities: ['maneuvering_ace'] },
    });
    const unit = session.currentState.units.m1;
    const from = unit.position;
    const facing = unit.facing;
    const target = lateralRightOf(from, facing);
    const grid = makeGrid({
      [coordToKey(from)]: TerrainType.Pavement,
      [coordToKey(target)]: WATER_1,
    });
    const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };

    // Step-1 Run lateral shift into Depth-1 water: 2 (water-1) + 1 (shift) = 3 MP.
    session = declareMovement(
      session,
      'm1',
      from,
      target,
      facing,
      MovementType.Run,
      3,
      2,
      [from, target],
    );
    const beforeTerrain = session.events.length;
    const afterTerrain = appendInteractiveMovementTerrainEffects(session, {
      grid,
      unitId: 'm1',
      fromFacing: facing,
      capability,
      d6Roller: () => 1,
    });

    expect(
      psrRecords(afterTerrain.events.slice(beforeTerrain)).map(
        (entry) => entry.reasonCode,
      ),
    ).not.toContain(PSRTrigger.Skidding);
  });

  it('T7: preserves Quad leg profile and paid-stand / hull-down / conversion reserves on Quad Maneuvering Ace lateral shifts while never falsely matching non-MA biped stand-up moves', () => {
    // Raw capability omits mekLegProfile: 'quad'; mover.isQuad === true supplies it.
    const rawQuadCapability: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
    };

    // (a) Combined standUpAttempt + Quad lateral shift: 2 (stand) + 1 (quad shift) = 3 MP.
    let combinedStand = sessionAtMovement({
      unit: { abilities: ['maneuvering_ace'], isQuad: true },
    });
    const from = combinedStand.currentState.units.m1.position;
    const facing = combinedStand.currentState.units.m1.facing;
    const target = lateralRightOf(from, facing);
    const pavementGrid = makeGrid({
      [coordToKey(from)]: TerrainType.Pavement,
      [coordToKey(target)]: TerrainType.Pavement,
    });

    combinedStand = makeProne(combinedStand, 'm1');
    combinedStand = attemptStandUp(
      combinedStand,
      'm1',
      fixed2d6(12),
      'normal',
      rawQuadCapability,
    );
    combinedStand = declareMovement(
      combinedStand,
      'm1',
      from,
      target,
      facing,
      MovementType.Run,
      3,
      2,
      [from, target],
      { standUpAttempt: true, standUpSucceeded: true, standUpMode: 'normal' },
    );
    const combinedBefore = combinedStand.events.length;
    const combinedAfter = appendInteractiveMovementTerrainEffects(
      combinedStand,
      {
        grid: pavementGrid,
        unitId: 'm1',
        fromFacing: facing,
        capability: rawQuadCapability,
        d6Roller: () => 1,
      },
    );
    expect(psrRecords(combinedAfter.events.slice(combinedBefore))).toEqual([]);

    // (b) Standalone UnitStood earlier in Movement phase (standUpAttempt omitted on MovementDeclared):
    let standaloneStand = sessionAtMovement({
      unit: { abilities: ['maneuvering_ace'], isQuad: true },
    });
    standaloneStand = makeProne(standaloneStand, 'm1');
    standaloneStand = attemptStandUp(
      standaloneStand,
      'm1',
      fixed2d6(12),
      'normal',
      rawQuadCapability,
    );
    standaloneStand = declareMovement(
      standaloneStand,
      'm1',
      from,
      target,
      facing,
      MovementType.Run,
      3,
      2,
      [from, target],
    );
    const standaloneBefore = standaloneStand.events.length;
    const standaloneAfter = appendInteractiveMovementTerrainEffects(
      standaloneStand,
      {
        grid: pavementGrid,
        unitId: 'm1',
        fromFacing: facing,
        capability: rawQuadCapability,
        d6Roller: () => 1,
      },
    );
    expect(psrRecords(standaloneAfter.events.slice(standaloneBefore))).toEqual(
      [],
    );

    // (c) Hull-down exit + Quad lateral shift: 2 (hull-down exit) + 1 (quad shift) = 3 MP.
    let hullDownExit = sessionAtMovement({
      unit: { abilities: ['maneuvering_ace'], isQuad: true },
    });
    hullDownExit = declareMovement(
      hullDownExit,
      'm1',
      from,
      target,
      facing,
      MovementType.Run,
      3,
      2,
      [from, target],
      { hullDownExitAttempt: true },
    );
    const hullDownBefore = hullDownExit.events.length;
    const hullDownAfter = appendInteractiveMovementTerrainEffects(
      hullDownExit,
      {
        grid: pavementGrid,
        unitId: 'm1',
        fromFacing: facing,
        capability: rawQuadCapability,
        d6Roller: () => 1,
      },
    );
    expect(psrRecords(hullDownAfter.events.slice(hullDownBefore))).toEqual([]);

    // (d) Standing Quad with conversion reserve: 1 (conversion) + 1 (quad shift) = 2 MP.
    let conversionMove = sessionAtMovement({
      unit: { abilities: ['maneuvering_ace'], isQuad: true },
    });
    conversionMove = declareMovement(
      conversionMove,
      'm1',
      from,
      target,
      facing,
      MovementType.Run,
      2,
      2,
      [from, target],
      { conversionStepCount: 1, conversionMpCost: 1 },
    );
    const conversionBefore = conversionMove.events.length;
    const conversionAfter = appendInteractiveMovementTerrainEffects(
      conversionMove,
      {
        grid: pavementGrid,
        unitId: 'm1',
        fromFacing: facing,
        capability: rawQuadCapability,
        d6Roller: () => 1,
      },
    );
    expect(psrRecords(conversionAfter.events.slice(conversionBefore))).toEqual(
      [],
    );

    // Negative control: non-MA Biped standing up and moving 1 hex NE into Rubble
    // pays 2 (stand) + 0 (free turn) + 2 (rubble) + 1 (final turn) = 5 MP.
    // Subtracting standingCost blindly would yield 3 === biped lateral cost and erase EnteringRubble!
    const rubbleGrid = makeGrid({ [coordToKey(target)]: TerrainType.Rubble });
    let bipedStand = sessionAtMovement();
    bipedStand = makeProne(bipedStand, 'm1');
    bipedStand = attemptStandUp(
      bipedStand,
      'm1',
      fixed2d6(12),
      'normal',
      rawQuadCapability,
    );
    bipedStand = declareMovement(
      bipedStand,
      'm1',
      from,
      target,
      facing,
      MovementType.Walk,
      5,
      1,
      [from, target],
      { standUpAttempt: true, standUpSucceeded: true, standUpMode: 'normal' },
    );
    const bipedBefore = bipedStand.events.length;
    const bipedAfter = appendInteractiveMovementTerrainEffects(bipedStand, {
      grid: rubbleGrid,
      unitId: 'm1',
      fromFacing: facing,
      capability: rawQuadCapability,
      d6Roller: () => 1,
    });
    expect(psrRecords(bipedAfter.events.slice(bipedBefore))).toEqual([
      {
        reasonCode: PSRTrigger.EnteringRubble,
        additionalModifier: 0,
        triggerSource: 'movement-step:1',
      },
    ]);
  });

  it('T8: forwards ground turn rules (intact vs damaged tripod), startsAfterStanding, and full movementContext to decomposeMovementSteps', () => {
    const env: IEnvironmentalConditions = {
      ...DEFAULT_ENVIRONMENTAL_CONDITIONS,
      light: 'dusk',
    };
    const capability: IMovementCapability = {
      walkMP: 5,
      runMP: 8,
      jumpMP: 0,
      waterCapability: { limitedAmphibious: true },
    };

    let intactTripod = sessionAtMovement({
      unit: { isTripod: true },
      optionalRules: ['playtest2'],
      environmentalConditions: env,
    });
    const from = intactTripod.currentState.units.m1.position;
    const facing = intactTripod.currentState.units.m1.facing;
    const target = lateralRightOf(from, facing);
    const grid = makeGrid({ [coordToKey(target)]: TerrainType.Rubble });

    intactTripod = makeProne(intactTripod, 'm1');
    intactTripod = attemptStandUp(
      intactTripod,
      'm1',
      fixed2d6(12),
      'normal',
      capability,
    );
    const declared: IMovementDeclaredPayload = {
      unitId: 'm1',
      from,
      to: target,
      facing: ((facing + 3) % 6) as Facing,
      movementType: MovementType.Walk,
      mpUsed: 6,
      heatGenerated: 1,
      path: [from, target],
    };

    buildInteractiveMovementTerrainEvents(
      intactTripod,
      {
        grid,
        declared,
        fromFacing: facing,
        mover: intactTripod.currentState.units.m1,
        capability,
      },
      intactTripod.events.length,
    );

    expect(decomposeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        turnRules: {
          turnsAreFree: false,
          onlyFirstOfConsecutiveTurnsCosts: true,
        },
        startsAfterStanding: true,
        movementContext: expect.objectContaining({
          declaredMovementType: MovementType.Walk,
          isFirstStep: true,
          environmentalConditions: env,
          optionalRules: ['playtest2'],
          waterCapability: { limitedAmphibious: true },
        }),
      }),
    );

    // Damaged tripod (center_leg destroyed) loses consecutive-turn discount.
    decomposeMock.mockClear();
    const damagedSession = sessionAtMovement({ unit: { isTripod: true } });
    const damagedMover = {
      ...damagedSession.currentState.units.m1,
      destroyedLocations: ['center_leg'],
    };
    buildInteractiveMovementTerrainEvents(
      damagedSession,
      {
        grid,
        declared,
        fromFacing: facing,
        mover: damagedMover,
        capability,
      },
      damagedSession.events.length,
    );
    expect(decomposeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        turnRules: {
          turnsAreFree: false,
          onlyFirstOfConsecutiveTurnsCosts: false,
        },
        startsAfterStanding: false,
      }),
    );
  });
});

describe('commitValidation fallback buildMovementEventPath preserves movement facts', () => {
  it('T9: passes runtime capability, full movementContext (optionalRules, weather, waterCapability, unitHeight), and reserve-subtracted maxCost so findPath succeeds for non-default movers', () => {
    const baseSession = sessionAtMovement({
      unit: { abilities: ['maneuvering_ace'], isQuad: true },
    });
    const baseUnit = baseSession.currentState.units.m1;
    const from = baseUnit.position;
    const facing = baseUnit.facing;
    const target = lateralRightOf(from, facing);
    const grid = makeGrid({
      [coordToKey(from)]: WATER_1,
      [coordToKey(target)]: WATER_2,
    });
    const env: IEnvironmentalConditions = {
      ...DEFAULT_ENVIRONMENTAL_CONDITIONS,
      light: 'dawn',
    };

    // Prone Quad Mech with destroyed gyro (shouldDeferImpossibleStandUpResolution = true,
    // so projection.reachable = false) + maneuvering_ace + quad_swim:
    // planMovement takes the Quad lateral shift (path: undefined, mpCost = 2 stand + 1 water = 3),
    // exercising commitValidation's buildMovementEventPath fallback!
    const quadSwimmerUnit = {
      ...baseUnit,
      prone: true,
      componentDamage: {
        ...(baseUnit.componentDamage ?? DEFAULT_COMPONENT_DAMAGE),
        gyroHits: 2,
        engineHits: 0,
        sensorHits: 0,
      },
    };
    const quadSwimCapability: IMovementCapability = {
      walkMP: 5,
      runMP: 8,
      jumpMP: 0,
      movementMode: 'quad_swim',
      unitHeight: 2,
      waterCapability: { fullyAmphibious: true },
    };

    const swimResult = validateCommittedMovement({
      grid,
      unit: quadSwimmerUnit,
      to: target,
      facing,
      movementType: MovementType.Walk,
      capability: quadSwimCapability,
      environmentalConditions: env,
      optionalRules: ['playtest2'],
    });

    expect(swimResult).toMatchObject({
      valid: true,
      mpCost: 3,
      path: [from, target],
    });
    expect(buildMovementEventPathMock).toHaveBeenCalledTimes(1);
    expect(buildMovementEventPathMock).toHaveBeenCalledWith(
      expect.objectContaining({
        capability: expect.objectContaining({
          movementMode: 'quad_swim',
          mekLegProfile: 'quad',
          unitHeight: 2,
          waterCapability: { fullyAmphibious: true },
        }),
        maxCost: 1,
        movementContext: expect.objectContaining({
          declaredMovementType: MovementType.Walk,
          environmentalConditions: env,
          optionalRules: ['playtest2'],
          pilotAbilities: ['maneuvering_ace'],
          unitHeight: 2,
          waterCapability: { fullyAmphibious: true },
        }),
      }),
    );
    // Without capability ('quad_swim'), findPath prices Depth-2 water as 'walk' (4 MP > maxCost 1) and returns null!
    expect(findPathMock.mock.results.at(-1)?.value).toEqual([from, target]);

    // Second fallback check: ordinary Quad Mech (movementMode: 'walk') under playtest2 entering Depth-2 water.
    // Under playtest2, Depth-2 water costs 3 MP (+ 2 stand = 5 MP); without optionalRules it costs 4 MP > maxCost 3!
    buildMovementEventPathMock.mockClear();
    findPathMock.mockClear();
    const playtest2QuadCapability: IMovementCapability = {
      walkMP: 5,
      runMP: 8,
      jumpMP: 0,
      movementMode: 'walk',
    };
    const playtest2Result = validateCommittedMovement({
      grid,
      unit: quadSwimmerUnit,
      to: target,
      facing,
      movementType: MovementType.Walk,
      capability: playtest2QuadCapability,
      optionalRules: ['playtest2'],
    });
    expect(playtest2Result).toMatchObject({
      valid: true,
      mpCost: 5,
      path: [from, target],
    });
    expect(buildMovementEventPathMock).toHaveBeenCalledWith(
      expect.objectContaining({
        capability: expect.objectContaining({
          movementMode: 'walk',
          mekLegProfile: 'quad',
        }),
        maxCost: 3,
        movementContext: expect.objectContaining({
          declaredMovementType: MovementType.Walk,
          optionalRules: ['playtest2'],
          pilotAbilities: ['maneuvering_ace'],
        }),
      }),
    );
    expect(findPathMock.mock.results.at(-1)?.value).toEqual([from, target]);

    // Preserve in-place jump posture guard (prone / hull-down / hasJustStood).
    const jumpCap: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 4 };
    expect(
      validateCommittedMovement({
        grid: makeGrid(),
        unit: baseUnit,
        to: from,
        facing: ((facing + 3) % 6) as Facing,
        movementType: MovementType.Jump,
        capability: jumpCap,
        hasJustStood: true,
      }),
    ).toMatchObject({
      valid: false,
      reason: 'InvalidDestination',
    });
  });
});
