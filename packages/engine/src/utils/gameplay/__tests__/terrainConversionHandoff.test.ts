/**
 * Focused verification of the G3 post-declare terrain & running-damage handoff
 * for converting QuadVees across Human interactive, AI interactive, Runner,
 * and Replay/Recovery paths.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` references
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - `megamek/src/megamek/common/units/QuadVee.java:401-405`
 *   (`canFall`: `(CONV_MODE_MEK && !isProne()) || (convertingNow && game.getPhase().isMovement() && !isProne())`)
 * - `megamek/src/megamek/server/totalWarfare/MovePathHandler.java:1282-1286,1811-1818,2566-2567`
 *   (`convertingNow` is set on `CONVERT_MODE` and remains true across terrain and running-damage PSR checks)
 * - `megamek/src/megamek/common/units/Entity.java:8106,9241-9290,9539-9568,9615-9639`
 *   (`checkRecklessMove`, `checkRubbleMove`, `checkWaterMove` gate on `canFall()`; `convertingNow` clears on `newRound`)
 * - `megamek/src/megamek/common/units/LandAirMek.java:507-520,1105-1107`
 *   (numeric `conversionMode: 1` on LAM is AirMek, never QuadVee vehicle mode)
 */
import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IAIPlayer } from '@/simulation/ai/IAIPlayer';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { executeAuthoritativeAIMovement } from '@/engine/aiMovementResolution';
import {
  applyInteractiveSessionMovement,
  applyInteractiveSessionRuntimeMovementState,
} from '@/engine/InteractiveSession.actions';
import { commitValidatedMovement } from '@/simulation/runner/phases/movementCommit';
import { queueMovementTerrainPSRs } from '@/simulation/runner/phases/movementTerrainPsr';
import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
  PSRTrigger,
  type IGameEvent,
  type IGameSession,
  type IGameState,
  type IGameUnit,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IPSRTriggeredPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { toMovementCapability } from '@/utils/gameplay/adaptedUnitProjection';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import {
  advancePhase,
  createGameSession,
  hydrateGameSessionFromEvents,
  replayToSequence,
  startGame,
} from '@/utils/gameplay/gameSession';
import { buildInteractiveMovementTerrainEvents } from '@/utils/gameplay/gameSessionMovementTerrain';
import { createDefaultComponentDamage } from '@/utils/gameplay/gameSessionPSRResolution';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';

const UNITS_ROOT = path.resolve(process.cwd(), 'public/data/units');
const ARION_PATH = 'battlemechs/6-dark-age/experimental/Arion Unknown.json';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const NORTH_1: IHexCoordinate = { q: 0, r: -1 };

const RUBBLE_1 = JSON.stringify([{ type: TerrainType.Rubble, level: 1 }]);
const WATER_1 = JSON.stringify([{ type: TerrainType.Water, level: 1 }]);
const ICE_1 = JSON.stringify([{ type: TerrainType.Ice, level: 1 }]);

function loadCatalogUnit(relativePath: string): IFullUnit {
  return JSON.parse(
    readFileSync(path.join(UNITS_ROOT, relativePath), 'utf8'),
  ) as IFullUnit;
}

function makeGrid(terrain: Readonly<Record<string, string>> = {}): IHexGrid {
  const base = createHexGrid({ radius: 6 });
  for (const [key, tag] of Object.entries(terrain)) {
    const hex = base.hexes.get(key);
    if (hex) base.hexes.set(key, { ...hex, terrain: tag });
  }
  return base;
}

function makeInteractiveArionSession(
  unitId: string,
  arionCatalog: IFullUnit,
  terrainAtNorth?: string,
): {
  session: IGameSession;
  grid: IHexGrid;
  start: IHexCoordinate;
  north: IHexCoordinate;
  capability: IMovementCapability;
  movementByUnit: Map<string, IMovementCapability>;
} {
  const adapted = adaptUnitFromData(arionCatalog, {
    side: GameSide.Player,
    position: ORIGIN,
    facing: Facing.North,
  });
  const capability = toMovementCapability(adapted);
  const unitType = Object.values(UnitType).find(
    (type) => type === adapted.unitType,
  );
  if (!unitType) throw new Error(`Missing catalog unit type for ${unitId}`);
  const gameUnit: IGameUnit = {
    id: unitId,
    name: `${arionCatalog.chassis} ${arionCatalog.model}`,
    side: GameSide.Player,
    unitRef: arionCatalog.id,
    unitType,
    tonnage: adapted.tonnage,
    pilotRef: 'pilot-1',
    gunnery: 4,
    piloting: 5,
    ...(adapted.isQuad ? { isQuad: true } : {}),
    ...(adapted.isTripod ? { isTripod: true } : {}),
  };

  let session = createGameSession(
    {
      seed: 42,
      mapRadius: 4,
      turnLimit: 0,
      victoryConditions: [],
      optionalRules: [],
    },
    [gameUnit],
    { id: `handoff-${unitId}` },
  );
  session = startGame(session, GameSide.Player);
  session = advancePhase(session); // Initiative -> Movement

  const start = session.currentState.units[unitId].position;
  const north: IHexCoordinate = { q: start.q, r: start.r - 1 };
  const terrain = terrainAtNorth ? { [coordToKey(north)]: terrainAtNorth } : {};

  return {
    session,
    grid: makeGrid(terrain),
    start,
    north,
    capability,
    movementByUnit: new Map([[unitId, capability]]),
  };
}

function triggeredPsrCodes(events: readonly IGameEvent[]): PSRTrigger[] {
  return events
    .filter((event) => event.type === GameEventType.PSRTriggered)
    .map((event) => (event.payload as IPSRTriggeredPayload).reasonCode)
    .filter((code): code is PSRTrigger => code !== undefined);
}

function makeDeterministicBot(
  to: IHexCoordinate,
  facing: Facing,
  movementType: MovementType,
): IAIPlayer {
  return {
    evaluateRetreat: () => null,
    playMovementPhase: (unit) => ({
      type: GameEventType.MovementDeclared,
      payload: {
        unitId: unit.unitId,
        from: unit.position,
        to,
        facing,
        movementType,
        mpUsed: 1,
        heatGenerated: 1,
      },
    }),
    playAttackPhase: () => null,
    playPhysicalAttackPhase: () => null,
  };
}

describe('G3 post-declare terrain & running-damage handoff for converting QuadVees', () => {
  const arionCatalog = loadCatalogUnit(ARION_PATH);

  describe('Human interactive path (InteractiveSession -> gameSessionMovementTerrain)', () => {
    it.each([
      {
        label: 'Rubble in tracked vehicle conversion',
        conversionMode: 'tracked' as const,
        terrain: RUBBLE_1,
        expectedPsr: PSRTrigger.EnteringRubble,
      },
      {
        label: 'Ice in tracked vehicle conversion',
        conversionMode: 'tracked' as const,
        terrain: ICE_1,
        expectedPsr: PSRTrigger.MovingOnIce,
      },
      {
        label: 'Rubble in numeric 1 vehicle conversion',
        conversionMode: 1 as const,
        terrain: RUBBLE_1,
        expectedPsr: PSRTrigger.EnteringRubble,
      },
    ])(
      'preserves canFall after applyMovementDeclared clears pending conversion reserves ($label)',
      ({ conversionMode, terrain, expectedPsr }) => {
        const {
          session: initial,
          grid,
          start,
          north,
          movementByUnit,
        } = makeInteractiveArionSession('arion-1', arionCatalog, terrain);

        const converted = applyInteractiveSessionRuntimeMovementState({
          session: initial,
          unitId: 'arion-1',
          patch: {
            conversionMode,
            source: 'conversion_action',
            conversionStepCount: 1,
            conversionMpCost: 2,
          },
        });
        expect(
          converted.currentState.units['arion-1'].pendingConversionStepCount,
        ).toBe(1);
        expect(
          converted.currentState.units['arion-1'].pendingConversionMpCost,
        ).toBe(2);

        const moved = applyInteractiveSessionMovement({
          session: converted,
          grid,
          movementByUnit,
          unitId: 'arion-1',
          to: north,
          facing: Facing.North,
          movementType: MovementType.Walk,
          path: [start, north],
          diceRoller: diceRollerFromD6(() => 6),
        });

        const declaredEvent = moved.events.find(
          (event) => event.type === GameEventType.MovementDeclared,
        );
        expect(declaredEvent).toBeDefined();
        const declaredPayload = declaredEvent!
          .payload as IMovementDeclaredPayload;
        expect(declaredPayload.conversionStepCount).toBe(1);
        expect(declaredPayload.conversionMpCost).toBe(2);
        expect(declaredPayload.heatGenerated).toBe(1);

        // Reserves are cleared on post-declare state while the terrain PSR was still emitted.
        expect(
          moved.currentState.units['arion-1'].pendingConversionStepCount,
        ).toBeUndefined();
        expect(
          moved.currentState.units['arion-1'].pendingConversionMpCost,
        ).toBeUndefined();
        expect(triggeredPsrCodes(moved.events)).toEqual([expectedPsr]);
      },
    );

    it('preserves water-entry canFall in buildInteractiveMovementTerrainEvents when declared carries conversion evidence', () => {
      const { session, capability } = makeInteractiveArionSession(
        'arion-water',
        arionCatalog,
      );
      const grid = makeGrid({ [coordToKey(NORTH_1)]: WATER_1 });
      const postDeclareMover: IUnitGameState = {
        ...session.currentState.units['arion-water'],
        position: NORTH_1,
        facing: Facing.North,
        conversionMode: 'tracked',
      };

      const events = buildInteractiveMovementTerrainEvents(
        session,
        {
          grid,
          fromFacing: Facing.North,
          mover: postDeclareMover,
          capability,
          declared: {
            unitId: 'arion-water',
            from: ORIGIN,
            to: NORTH_1,
            facing: Facing.North,
            movementType: MovementType.Walk,
            mpUsed: 4,
            heatGenerated: 1,
            conversionStepCount: 1,
            conversionMpCost: 2,
            path: [ORIGIN, NORTH_1],
          },
        },
        session.events.length,
      );

      expect(triggeredPsrCodes(events)).toEqual([PSRTrigger.EnteringWater]);
    });

    it.each(['tracked', 1] as const)(
      'suppresses falling terrain PSRs for settled (non-converting) QuadVee in vehicle mode (%s)',
      (conversionMode) => {
        const {
          session: initial,
          grid,
          start,
          north,
          movementByUnit,
        } = makeInteractiveArionSession(
          'arion-settled',
          arionCatalog,
          RUBBLE_1,
        );

        const settled = applyInteractiveSessionRuntimeMovementState({
          session: initial,
          unitId: 'arion-settled',
          patch: { source: 'scenario_setup', conversionMode },
        });
        expect(
          settled.currentState.units['arion-settled']
            .pendingConversionStepCount,
        ).toBeUndefined();

        const moved = applyInteractiveSessionMovement({
          session: settled,
          grid,
          movementByUnit,
          unitId: 'arion-settled',
          to: north,
          facing: Facing.North,
          movementType: MovementType.Walk,
          path: [start, north],
        });

        expect(triggeredPsrCodes(moved.events)).toEqual([]);
      },
    );

    it('keeps prone converting QuadVee exempt from falling PSRs (QuadVee.java:403-404)', () => {
      const { session, capability } = makeInteractiveArionSession(
        'arion-prone',
        arionCatalog,
      );
      const grid = makeGrid({ [coordToKey(NORTH_1)]: RUBBLE_1 });
      const proneMover: IUnitGameState = {
        ...session.currentState.units['arion-prone'],
        position: NORTH_1,
        facing: Facing.North,
        prone: true,
        conversionMode: 'tracked',
      };

      const events = buildInteractiveMovementTerrainEvents(
        session,
        {
          grid,
          fromFacing: Facing.North,
          mover: proneMover,
          capability,
          declared: {
            unitId: 'arion-prone',
            from: ORIGIN,
            to: NORTH_1,
            facing: Facing.North,
            movementType: MovementType.Walk,
            mpUsed: 4,
            heatGenerated: 1,
            conversionStepCount: 1,
            conversionMpCost: 2,
            path: [ORIGIN, NORTH_1],
          },
        },
        session.events.length,
      );

      expect(triggeredPsrCodes(events)).toEqual([]);
    });

    it('keeps Vehicle -> Mek converting QuadVee fall-eligible in rubble', () => {
      const {
        session: initial,
        grid,
        start,
        north,
        movementByUnit,
      } = makeInteractiveArionSession('arion-v2m', arionCatalog, RUBBLE_1);

      const inVehicle = applyInteractiveSessionRuntimeMovementState({
        session: initial,
        unitId: 'arion-v2m',
        patch: { source: 'scenario_setup', conversionMode: 'tracked' },
      });
      const convertingToMek = applyInteractiveSessionRuntimeMovementState({
        session: inVehicle,
        unitId: 'arion-v2m',
        patch: {
          conversionMode: 'mek',
          source: 'conversion_action',
          conversionStepCount: 1,
          conversionMpCost: 2,
        },
      });
      const moved = applyInteractiveSessionMovement({
        session: convertingToMek,
        grid,
        movementByUnit,
        unitId: 'arion-v2m',
        to: north,
        facing: Facing.North,
        movementType: MovementType.Walk,
        path: [start, north],
        diceRoller: diceRollerFromD6(() => 6),
      });

      expect(triggeredPsrCodes(moved.events)).toEqual([
        PSRTrigger.EnteringRubble,
      ]);
    });

    it('does not misclassify LAM AirMek numeric conversionMode 1 as QuadVee vehicle mode', () => {
      const { session } = makeInteractiveArionSession('lam-1', arionCatalog);
      const grid = makeGrid({ [coordToKey(NORTH_1)]: RUBBLE_1 });
      const lamCapability: IMovementCapability = {
        walkMP: 6,
        runMP: 9,
        jumpMP: 3,
        movementMode: 'walk',
        movementHeatProfile: 'mek',
        unitHeightProfile: { kind: 'lam', standingHeight: 2 },
      };
      const lamMover: IUnitGameState = {
        ...session.currentState.units['lam-1'],
        unitType: 'BattleMech',
        position: NORTH_1,
        facing: Facing.North,
        conversionMode: 1,
      };

      const events = buildInteractiveMovementTerrainEvents(
        session,
        {
          grid,
          fromFacing: Facing.North,
          mover: lamMover,
          capability: lamCapability,
          declared: {
            unitId: 'lam-1',
            from: ORIGIN,
            to: NORTH_1,
            facing: Facing.North,
            movementType: MovementType.Walk,
            mpUsed: 2,
            heatGenerated: 1,
            path: [ORIGIN, NORTH_1],
          },
        },
        session.events.length,
      );

      expect(triggeredPsrCodes(events)).toEqual([PSRTrigger.EnteringRubble]);
    });
  });

  describe('AI interactive path (executeAuthoritativeAIMovement -> gameSessionMovementTerrain)', () => {
    it('emits EnteringRubble for a converting QuadVee and suppresses it when settled in vehicle mode', () => {
      const {
        session: initial,
        grid,
        north,
        capability,
      } = makeInteractiveArionSession('arion-ai', arionCatalog, RUBBLE_1);

      const convertingSession = applyInteractiveSessionRuntimeMovementState({
        session: initial,
        unitId: 'arion-ai',
        patch: {
          conversionMode: 'tracked',
          source: 'conversion_action',
          conversionStepCount: 1,
          conversionMpCost: 2,
        },
      });
      const afterConvertingAi = executeAuthoritativeAIMovement({
        session: convertingSession,
        grid,
        unitId: 'arion-ai',
        unit: convertingSession.currentState.units['arion-ai'],
        capability,
        botPlayer: makeDeterministicBot(north, Facing.North, MovementType.Walk),
        weaponsByUnit: new Map(),
        gunneryByUnit: new Map(),
      });

      expect(
        afterConvertingAi.currentState.units['arion-ai']
          .pendingConversionStepCount,
      ).toBeUndefined();
      expect(
        afterConvertingAi.currentState.units['arion-ai']
          .pendingConversionMpCost,
      ).toBeUndefined();
      expect(triggeredPsrCodes(afterConvertingAi.events)).toEqual([
        PSRTrigger.EnteringRubble,
      ]);

      const settledSession = applyInteractiveSessionRuntimeMovementState({
        session: initial,
        unitId: 'arion-ai',
        patch: { source: 'scenario_setup', conversionMode: 'tracked' },
      });
      const afterSettledAi = executeAuthoritativeAIMovement({
        session: settledSession,
        grid,
        unitId: 'arion-ai',
        unit: settledSession.currentState.units['arion-ai'],
        capability,
        botPlayer: makeDeterministicBot(north, Facing.North, MovementType.Walk),
        weaponsByUnit: new Map(),
        gunneryByUnit: new Map(),
      });

      expect(triggeredPsrCodes(afterSettledAi.events)).toEqual([]);
    });
  });

  describe('Runner path (commitValidatedMovement -> movementTerrainPsr & movementDamagePsr)', () => {
    const hydrated = toMovementCapability(adaptUnitFromData(arionCatalog));
    if (!hydrated) throw new Error('Missing Arion movement capability');
    const runnerCapability = hydrated;

    function makeRunnerState(
      unitOverrides: Partial<IUnitGameState>,
    ): IGameState {
      const baseUnit: IUnitGameState = {
        ...createMinimalUnitState('arion-r1', GameSide.Player, ORIGIN),
        unitType: 'BattleMech',
        tonnage: arionCatalog.tonnage,
        piloting: 4,
        facing: Facing.North,
        ...unitOverrides,
      };
      return {
        gameId: 'runner-g3',
        turn: 1,
        phase: GamePhase.Movement,
        units: { 'arion-r1': baseUnit },
      } as unknown as IGameState;
    }

    it.each([
      {
        label: 'tracked + Rubble',
        conversionMode: 'tracked' as const,
        terrain: RUBBLE_1,
        expectedPsr: PSRTrigger.EnteringRubble,
      },
      {
        label: 'tracked + Water',
        conversionMode: 'tracked' as const,
        terrain: WATER_1,
        expectedPsr: PSRTrigger.EnteringWater,
      },
      {
        label: 'numeric 1 + Rubble',
        conversionMode: 1 as const,
        terrain: RUBBLE_1,
        expectedPsr: PSRTrigger.EnteringRubble,
      },
    ])(
      'preserves terrain canFall while clearing reserves in commitValidatedMovement ($label)',
      ({ conversionMode, terrain, expectedPsr }) => {
        const grid = makeGrid({ [coordToKey(NORTH_1)]: terrain });
        const state = makeRunnerState({
          conversionMode,
          pendingConversionStepCount: 1,
          pendingConversionMpCost: 2,
        });
        const events: IGameEvent[] = [];

        const nextState = commitValidatedMovement({
          currentState: state,
          events,
          gameId: 'runner-g3',
          grid,
          unitId: 'arion-r1',
          unit: state.units['arion-r1'],
          payload: {
            unitId: 'arion-r1',
            from: ORIGIN,
            to: NORTH_1,
            facing: Facing.North,
            movementType: MovementType.Walk,
            mpUsed: 4,
            heatGenerated: 1,
          },
          validationCapability: runnerCapability,
          mpCost: 4,
          heatGenerated: 1,
          path: [ORIGIN, NORTH_1],
          d6Roller: () => 4,
        });

        const declared = events.find(
          (event) => event.type === GameEventType.MovementDeclared,
        )?.payload as IMovementDeclaredPayload;
        expect(declared.conversionStepCount).toBe(1);
        expect(declared.conversionMpCost).toBe(2);
        expect(
          nextState.units['arion-r1'].pendingConversionStepCount,
        ).toBeUndefined();
        expect(
          nextState.units['arion-r1'].pendingConversionMpCost,
        ).toBeUndefined();
        expect(triggeredPsrCodes(events)).toEqual([expectedPsr]);
        // Rolled where it was met (8 against 4 passes), so nothing is queued.
        expect(
          events.filter((event) => event.type === GameEventType.PSRResolved),
        ).toHaveLength(1);
        expect(nextState.units['arion-r1'].pendingPSRs ?? []).toEqual([]);
      },
    );

    it('preserves running-with-damage PSR for converting QuadVee running with gyro damage in runner', () => {
      const grid = makeGrid();
      const state = makeRunnerState({
        conversionMode: 'tracked',
        pendingConversionStepCount: 1,
        pendingConversionMpCost: 2,
        componentDamage: {
          ...createDefaultComponentDamage(),
          gyroHits: 1,
        },
      });
      const events: IGameEvent[] = [];

      const nextState = commitValidatedMovement({
        currentState: state,
        events,
        gameId: 'runner-g3',
        grid,
        unitId: 'arion-r1',
        unit: state.units['arion-r1'],
        payload: {
          unitId: 'arion-r1',
          from: ORIGIN,
          to: NORTH_1,
          facing: Facing.North,
          movementType: MovementType.Run,
          mpUsed: 3,
          heatGenerated: 2,
        },
        validationCapability: runnerCapability,
        mpCost: 3,
        heatGenerated: 2,
        path: [ORIGIN, NORTH_1],
        d6Roller: () => 4,
      });

      expect(
        nextState.units['arion-r1'].pendingConversionStepCount,
      ).toBeUndefined();
      expect(
        nextState.units['arion-r1'].pendingConversionMpCost,
      ).toBeUndefined();
      expect(triggeredPsrCodes(events)).toEqual([
        PSRTrigger.RunningDamagedGyro,
      ]);
    });

    it.each(['tracked', 1] as const)(
      'suppresses falling terrain PSRs for settled QuadVee in runner (%s)',
      (conversionMode) => {
        const grid = makeGrid({ [coordToKey(NORTH_1)]: RUBBLE_1 });
        const state = makeRunnerState({ conversionMode });
        const events: IGameEvent[] = [];

        const nextState = commitValidatedMovement({
          currentState: state,
          events,
          gameId: 'runner-g3',
          grid,
          unitId: 'arion-r1',
          unit: state.units['arion-r1'],
          payload: {
            unitId: 'arion-r1',
            from: ORIGIN,
            to: NORTH_1,
            facing: Facing.North,
            movementType: MovementType.Walk,
            mpUsed: 2,
            heatGenerated: 0,
          },
          validationCapability: runnerCapability,
          mpCost: 2,
          heatGenerated: 0,
          path: [ORIGIN, NORTH_1],
          d6Roller: () => 4,
        });

        expect(triggeredPsrCodes(events)).toEqual([]);
        expect(nextState.units['arion-r1'].pendingPSRs ?? []).toEqual([]);
      },
    );

    it('forwards unitHeightProfile and convertingNow through queueMovementTerrainPSRs directly', () => {
      const grid = makeGrid({ [coordToKey(NORTH_1)]: RUBBLE_1 });
      const state = makeRunnerState({ conversionMode: 1 });
      const steps = [{ kind: 'forward', index: 0, from: ORIGIN, to: NORTH_1 }];

      const settledEvents: IGameEvent[] = [];
      queueMovementTerrainPSRs({
        currentState: state,
        events: settledEvents,
        gameId: 'runner-g3',
        grid,
        unitId: 'arion-r1',
        movementType: MovementType.Walk,
        unitHeightProfile: runnerCapability.unitHeightProfile,
        steps,
      });
      expect(triggeredPsrCodes(settledEvents)).toEqual([]);

      const convertingEvents: IGameEvent[] = [];
      queueMovementTerrainPSRs({
        currentState: state,
        events: convertingEvents,
        gameId: 'runner-g3',
        grid,
        unitId: 'arion-r1',
        movementType: MovementType.Walk,
        unitHeightProfile: runnerCapability.unitHeightProfile,
        convertingNow: true,
        steps,
      });
      expect(triggeredPsrCodes(convertingEvents)).toEqual([
        PSRTrigger.EnteringRubble,
      ]);
    });
  });

  describe('Replay & Recovery path (hydrateGameSessionFromEvents / replayToSequence)', () => {
    it('replays live converting-QuadVee terrain PSRs equivalently and preserves mid-conversion recovery', () => {
      const {
        session: initial,
        grid,
        start,
        north,
        movementByUnit,
      } = makeInteractiveArionSession('arion-replay', arionCatalog, RUBBLE_1);

      const converted = applyInteractiveSessionRuntimeMovementState({
        session: initial,
        unitId: 'arion-replay',
        patch: {
          conversionMode: 'tracked',
          source: 'conversion_action',
          conversionStepCount: 1,
          conversionMpCost: 2,
        },
      });

      // Mid-phase recovery: hydrate right after RuntimeMovementStateChanged, before MovementDeclared.
      const recovered = hydrateGameSessionFromEvents(
        converted.id,
        converted.events,
      );
      expect(
        recovered.currentState.units['arion-replay'].pendingConversionStepCount,
      ).toBe(1);
      expect(
        recovered.currentState.units['arion-replay'].pendingConversionMpCost,
      ).toBe(2);

      const movedAfterRecovery = applyInteractiveSessionMovement({
        session: recovered,
        grid,
        movementByUnit,
        unitId: 'arion-replay',
        to: north,
        facing: Facing.North,
        movementType: MovementType.Walk,
        path: [start, north],
      });

      expect(triggeredPsrCodes(movedAfterRecovery.events)).toEqual([
        PSRTrigger.EnteringRubble,
      ]);

      // Full replay of emitted events reproduces exact unit state (PSR queued, reserves cleared).
      const replayedSession = hydrateGameSessionFromEvents(
        movedAfterRecovery.id,
        movedAfterRecovery.events,
      );
      const replayedAtEnd = replayToSequence(
        movedAfterRecovery,
        movedAfterRecovery.events[movedAfterRecovery.events.length - 1]
          .sequence,
      );

      expect(replayedSession.currentState.units['arion-replay']).toEqual(
        movedAfterRecovery.currentState.units['arion-replay'],
      );
      expect(replayedAtEnd.units['arion-replay']).toEqual(
        movedAfterRecovery.currentState.units['arion-replay'],
      );
      expect(
        replayedAtEnd.units['arion-replay'].pendingPSRs?.map(
          (psr) => psr.reasonCode,
        ),
      ).toEqual([PSRTrigger.EnteringRubble]);
      expect(
        replayedAtEnd.units['arion-replay'].pendingConversionStepCount,
      ).toBeUndefined();
      expect(
        replayedAtEnd.units['arion-replay'].pendingConversionMpCost,
      ).toBeUndefined();
      expect(replayedAtEnd.units['arion-replay'].lockState).toBe(
        LockState.Locked,
      );
    });
  });
});
