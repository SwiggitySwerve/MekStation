/**
 * Focused tests for:
 * 1. Entered-hex terrain PSR checks on real `lateral` steps (`terrainPsrTriggers.ts`)
 * 2. Authoritative lateral disambiguation, step-1 cost-context normalization, and
 *    historical fallback preservation (`eventPathDecomposition.ts` &
 *    `gameSessionMovementTerrain.ts`)
 * 3. Request/commit behavior, PSR ordering, and dice counts across both
 *    SimulationRunner and InteractiveSession paths.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` references
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - `megamek/src/megamek/common/moves/LateralStep.java:50-56` (`moveInDir`)
 * - `megamek/src/megamek/common/moves/SideStepStep.java:46-57` (quad vs biped MP)
 * - `megamek/src/megamek/common/moves/MoveStep.java:575-580,938-959,4089-4103`
 *   (`hasJustStood`, `addDistance(1)`, `evaluateFirstStep`, `!isFirstStep()` water run)
 * - `megamek/src/megamek/common/moves/MovePath.java:271-292` (`canShift`)
 * - `megamek/src/megamek/server/totalWarfare/MovePathHandler.java:3116,3621-3631,3806-3821,3904-3921,4132-4145,4728-4739`
 * - `megamek/src/megamek/common/units/Entity.java:9241-9293,9459-9534,9539-9639,11780-11782`
 */

import { describe, expect, it, jest } from '@jest/globals';

import { applyInteractiveSessionMovement } from '@/engine/InteractiveSession.actions';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runScriptedMove } from '@/simulation/runner/__tests__/movementPhase.behavior.test-helpers';
import { commitValidatedMovement } from '@/simulation/runner/phases/movementCommit';
import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import {
  AXIAL_DIRECTION_DELTAS,
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
  PSRTrigger,
  type IGameEvent,
  type IGameSession,
  type IGameState,
  type IGameUnit,
  type IHex,
  type IHexCoordinate,
  type IHexGrid,
  type ILateralStep,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IPSRTriggeredPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createUnitFellEvent } from '@/utils/gameplay/gameEvents';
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
import { resolvePendingPSRs } from '@/utils/gameplay/gameSessionPSRResolution';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/gameState/initialization';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { decomposeMovementSteps } from '@/utils/gameplay/movement/eventPathDecomposition';
import {
  planMovementTerrainEffects,
  type MovementTerrainEffect,
  type TerrainBearingMovementStep,
} from '@/utils/gameplay/movement/terrainPsrTriggers';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const LATERAL_RIGHT: IHexCoordinate = {
  q: ORIGIN.q + AXIAL_DIRECTION_DELTAS[Facing.Northeast].q,
  r: ORIGIN.r + AXIAL_DIRECTION_DELTAS[Facing.Northeast].r,
};
const WATER_1 = JSON.stringify([{ type: TerrainType.Water, level: 1 }]);
const WATER_2 = JSON.stringify([{ type: TerrainType.Water, level: 2 }]);
const WATER_3 = JSON.stringify([{ type: TerrainType.Water, level: 3 }]);

function makeGrid(terrain: Readonly<Record<string, string>> = {}): IHexGrid {
  const base = createHexGrid({ radius: 4 });
  const hexes = new Map<string, IHex>(base.hexes);
  for (const [key, tag] of Object.entries(terrain)) {
    const hex = hexes.get(key);
    if (hex) hexes.set(key, { ...hex, terrain: tag });
  }
  return { ...base, hexes };
}

function features(...list: readonly object[]): string {
  return JSON.stringify(list);
}

function lateralStep(
  index: number,
  from: IHexCoordinate,
  to: IHexCoordinate,
  direction: ILateralStep['direction'] = 'right',
): TerrainBearingMovementStep {
  return { kind: 'lateral', index, from, to, direction } as ILateralStep;
}

function effectCodes(
  effects: readonly MovementTerrainEffect[],
): readonly string[] {
  return effects.map((effect) =>
    effect.kind === 'psr' ? (effect.psr.reasonCode ?? '') : 'stuck',
  );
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

function sessionAtMovement(unit?: Partial<IGameUnit>): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [makeUnit('m1', GameSide.Player, unit), makeUnit('opp', GameSide.Opponent)],
  );
  session = startGame(session, GameSide.Player);
  session = advancePhase(session);
  return session;
}

function fixed2d6(total: number) {
  return () => ({
    dice: total >= 7 ? ([6, total - 6] as const) : ([1, total - 1] as const),
    total,
    isSnakeEyes: total === 2,
    isBoxcars: total === 12,
  });
}

describe('L1-L2: planMovementTerrainEffects handles entered-hex terrain checks on lateral steps', () => {
  it('L1: triggers water, rubble, ultra-rubble, ice, swamp, quicksand and overloaded building checks on lateral steps while skipping skidding and respecting exemptions', () => {
    // Water depths 1/2/3 -> modifiers -1 / 0 / +1.
    for (const [tag, level, modifier] of [
      [WATER_1, 1, -1],
      [WATER_2, 2, 0],
      [WATER_3, 3, 1],
    ] as const) {
      const effects = planMovementTerrainEffects({
        grid: makeGrid({ [coordToKey(LATERAL_RIGHT)]: tag }),
        unitId: 'm1',
        unit: { unitType: 'BattleMech' },
        movementType: MovementType.Walk,
        steps: [lateralStep(0, ORIGIN, LATERAL_RIGHT)],
      });
      expect(effects).toEqual([
        {
          kind: 'psr',
          psr: {
            entityId: 'm1',
            reason: 'Entering water',
            reasonCode: PSRTrigger.EnteringWater,
            additionalModifier: modifier,
            terrainLevel: level,
            triggerSource: 'movement-step:0',
            fallDrop: { height: level, waterDepth: level },
          },
        },
      ]);
    }

    // Water-exempt movement modes (e.g. wige) still skip water on lateral.
    expect(
      planMovementTerrainEffects({
        grid: makeGrid({ [coordToKey(LATERAL_RIGHT)]: WATER_1 }),
        unitId: 'm1',
        unit: { unitType: 'BattleMech' },
        movementType: MovementType.Walk,
        movementMode: 'wige',
        steps: [lateralStep(0, ORIGIN, LATERAL_RIGHT)],
      }),
    ).toEqual([]);

    // Rubble (+0) and ultra-rubble level 6 (+1).
    for (const [level, modifier] of [
      [1, 0],
      [6, 1],
    ] as const) {
      const effects = planMovementTerrainEffects({
        grid: makeGrid({
          [coordToKey(LATERAL_RIGHT)]: features({
            type: TerrainType.Rubble,
            level,
          }),
        }),
        unitId: 'm1',
        unit: { unitType: 'BattleMech' },
        movementType: MovementType.Walk,
        steps: [lateralStep(0, ORIGIN, LATERAL_RIGHT)],
      });
      expect(effects).toEqual([
        {
          kind: 'psr',
          psr: expect.objectContaining({
            reasonCode: PSRTrigger.EnteringRubble,
            additionalModifier: modifier,
            triggerSource: 'movement-step:0',
          }),
        },
      ]);
    }

    // Ice triggers MovingOnIce on both Walk and Run lateral steps (no Skidding!).
    for (const movementType of [MovementType.Walk, MovementType.Run]) {
      expect(
        effectCodes(
          planMovementTerrainEffects({
            grid: makeGrid({ [coordToKey(LATERAL_RIGHT)]: TerrainType.Ice }),
            unitId: 'm1',
            unit: { unitType: 'BattleMech' },
            movementType,
            steps: [lateralStep(0, ORIGIN, LATERAL_RIGHT)],
          }),
        ),
      ).toEqual([PSRTrigger.MovingOnIce]);
    }

    // Ice-covered water triggers ice only, not water.
    expect(
      effectCodes(
        planMovementTerrainEffects({
          grid: makeGrid({
            [coordToKey(LATERAL_RIGHT)]: features(
              { type: TerrainType.Ice, level: 1 },
              { type: TerrainType.Water, level: 1 },
            ),
          }),
          unitId: 'm1',
          unit: { unitType: 'BattleMech' },
          movementType: MovementType.Walk,
          steps: [lateralStep(0, ORIGIN, LATERAL_RIGHT)],
        }),
      ),
    ).toEqual([PSRTrigger.MovingOnIce]);

    // Swamp depth 1 and quicksand depth 2; swamp-to-swamp and paved swamp exempt.
    expect(
      planMovementTerrainEffects({
        grid: makeGrid({ [coordToKey(LATERAL_RIGHT)]: TerrainType.Swamp }),
        unitId: 'm1',
        unit: { unitType: 'BattleMech' },
        movementType: MovementType.Walk,
        steps: [lateralStep(0, ORIGIN, LATERAL_RIGHT)],
      }),
    ).toEqual([
      {
        kind: 'psr',
        psr: expect.objectContaining({
          reasonCode: PSRTrigger.SwampBogDown,
          additionalModifier: 0,
          terrainLevel: 1,
          triggerSource: 'movement-step:0',
        }),
      },
    ]);
    expect(
      planMovementTerrainEffects({
        grid: makeGrid({
          [coordToKey(LATERAL_RIGHT)]: features({
            type: TerrainType.Swamp,
            level: 2,
          }),
        }),
        unitId: 'm1',
        unit: { unitType: 'BattleMech' },
        movementType: MovementType.Walk,
        steps: [lateralStep(0, ORIGIN, LATERAL_RIGHT)],
      }),
    ).toEqual([
      {
        kind: 'psr',
        psr: expect.objectContaining({
          reasonCode: PSRTrigger.SwampBogDown,
          terrainLevel: 2,
          automaticFailure: true,
        }),
      },
    ]);
    expect(
      planMovementTerrainEffects({
        grid: makeGrid({
          [coordToKey(ORIGIN)]: TerrainType.Swamp,
          [coordToKey(LATERAL_RIGHT)]: TerrainType.Swamp,
        }),
        unitId: 'm1',
        unit: { unitType: 'BattleMech' },
        movementType: MovementType.Walk,
        steps: [lateralStep(0, ORIGIN, LATERAL_RIGHT)],
      }),
    ).toEqual([]);

    // Overloaded building collapse on lateral step.
    const buildingTag = features({
      type: TerrainType.Building,
      level: 2,
      constructionFactor: 40,
    });
    expect(
      effectCodes(
        planMovementTerrainEffects({
          grid: makeGrid({ [coordToKey(LATERAL_RIGHT)]: buildingTag }),
          unitId: 'm1',
          unit: { unitType: 'BattleMech', tonnage: 50 },
          movementType: MovementType.Walk,
          steps: [lateralStep(0, ORIGIN, LATERAL_RIGHT)],
        }),
      ),
    ).toEqual([PSRTrigger.BuildingCollapse]);
    expect(
      planMovementTerrainEffects({
        grid: makeGrid({ [coordToKey(LATERAL_RIGHT)]: buildingTag }),
        unitId: 'm1',
        unit: { unitType: 'BattleMech', tonnage: 40 },
        movementType: MovementType.Walk,
        steps: [lateralStep(0, ORIGIN, LATERAL_RIGHT)],
      }),
    ).toEqual([]);

    // Running lateral step on pavement never skids, and prone / Tank never fall-roll.
    expect(
      planMovementTerrainEffects({
        grid: makeGrid({
          [coordToKey(ORIGIN)]: TerrainType.Pavement,
          [coordToKey(LATERAL_RIGHT)]: TerrainType.Pavement,
        }),
        unitId: 'm1',
        unit: { unitType: 'BattleMech' },
        movementType: MovementType.Run,
        steps: [lateralStep(0, ORIGIN, LATERAL_RIGHT)],
      }),
    ).toEqual([]);
    expect(
      planMovementTerrainEffects({
        grid: makeGrid({ [coordToKey(LATERAL_RIGHT)]: WATER_1 }),
        unitId: 'm1',
        unit: { unitType: 'Tank' },
        movementType: MovementType.Walk,
        steps: [lateralStep(0, ORIGIN, LATERAL_RIGHT)],
      }),
    ).toEqual([]);
    expect(
      planMovementTerrainEffects({
        grid: makeGrid({ [coordToKey(LATERAL_RIGHT)]: WATER_1 }),
        unitId: 'm1',
        unit: { unitType: 'BattleMech', prone: true },
        movementType: MovementType.Walk,
        steps: [lateralStep(0, ORIGIN, LATERAL_RIGHT)],
      }),
    ).toEqual([]);
  });

  it('L2: preserves per-step PSR order on lateral entry and counts lateral hexes toward subsequent skid distance', () => {
    const combinedTerrain = features(
      { type: TerrainType.Water, level: 1 },
      { type: TerrainType.Rubble, level: 1 },
      { type: TerrainType.Building, level: 2, constructionFactor: 40 },
    );
    expect(
      effectCodes(
        planMovementTerrainEffects({
          grid: makeGrid({ [coordToKey(LATERAL_RIGHT)]: combinedTerrain }),
          unitId: 'm1',
          unit: { unitType: 'BattleMech', tonnage: 50 },
          movementType: MovementType.Walk,
          steps: [lateralStep(0, ORIGIN, LATERAL_RIGHT)],
        }),
      ),
    ).toEqual([
      PSRTrigger.EnteringWater,
      PSRTrigger.EnteringRubble,
      PSRTrigger.BuildingCollapse,
    ]);

    // 3 running lateral steps followed by a turn on pavement: distance=3 (>2 => modifier 0, not -1).
    const skidEffects = planMovementTerrainEffects({
      grid: makeGrid({ [coordToKey(ORIGIN)]: TerrainType.Pavement }),
      unitId: 'm1',
      unit: { unitType: 'BattleMech' },
      movementType: MovementType.Run,
      steps: [
        lateralStep(0, { q: 2, r: 0 }, { q: 2, r: 0 }),
        lateralStep(1, { q: 2, r: 0 }, { q: 2, r: 0 }),
        lateralStep(2, { q: 2, r: 0 }, { q: 2, r: 0 }),
        { kind: 'turn', index: 3, at: ORIGIN },
      ],
    });
    expect(skidEffects).toEqual([
      {
        kind: 'psr',
        psr: expect.objectContaining({
          reasonCode: PSRTrigger.Skidding,
          additionalModifier: 0,
          triggerSource: 'movement-step:3',
        }),
      },
    ]);
  });
});

describe('L3-L4: eventPathDecomposition authoritative lateral disambiguation, step-1 context & historical fallback', () => {
  it('L3: rejects ambiguous MP-only lateral inference at authoritative paths (non-MA, post-stand biped, turnsAreFree, startedProne) while keeping valid Quad post-stand lateral', () => {
    const grid = makeGrid();

    // (a) Authoritative movementContext WITHOUT maneuvering_ace must never classify as lateral.
    for (const movementContext of [
      { declaredMovementType: MovementType.Walk, pilotAbilities: [] },
      { declaredMovementType: MovementType.Walk },
    ]) {
      const nonMa = decomposeMovementSteps({
        from: ORIGIN,
        to: LATERAL_RIGHT,
        fromFacing: Facing.North,
        toFacing: Facing.North,
        movementType: MovementType.Walk,
        mpUsed: 2,
        path: [ORIGIN, LATERAL_RIGHT],
        grid,
        movementContext,
      });
      expect(nonMa.steps.map((s) => s.kind)).toEqual([
        'turn',
        'forward',
        'turn',
      ]);
      expect(nonMa.turningMpCost).toBe(2);
    }

    // (b) Maneuvering Ace BIPED with startsAfterStanding: normal (0+1+1=2) ties biped lateral (1+1=2),
    // so validation.ts strict `<` selects turn-forward-turn, NOT lateral.
    const maBipedAfterStand = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Run,
      mpUsed: 2,
      path: [ORIGIN, LATERAL_RIGHT],
      grid,
      startsAfterStanding: true,
      movementContext: {
        declaredMovementType: MovementType.Run,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(maBipedAfterStand.steps.map((s) => s.kind)).toEqual([
      'turn',
      'forward',
      'turn',
    ]);
    expect(maBipedAfterStand.turningMpCost).toBe(1);

    // (c) Maneuvering Ace QUAD with startsAfterStanding: quad lateral (1) < normal (0+1+1=2) -> lateral!
    const maQuadAfterStand = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Run,
      mpUsed: 1,
      path: [ORIGIN, LATERAL_RIGHT],
      grid,
      startsAfterStanding: true,
      movementCapability: {
        walkMP: 4,
        runMP: 6,
        jumpMP: 0,
        mekLegProfile: 'quad',
      },
      movementContext: {
        declaredMovementType: MovementType.Run,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(maQuadAfterStand.steps.map((s) => s.kind)).toEqual(['lateral']);
    expect(maQuadAfterStand.turningMpCost).toBe(0);

    // (d) Free-turning unit (turnsAreFree: true) never selects lateral even with quad profile + MA.
    const freeTurnsQuad = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 1,
      path: [ORIGIN, LATERAL_RIGHT],
      grid,
      movementCapability: {
        walkMP: 4,
        runMP: 6,
        jumpMP: 0,
        mekLegProfile: 'quad',
        turnsAreFree: true,
      },
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(freeTurnsQuad.steps.map((s) => s.kind)).toEqual([
      'turn',
      'forward',
      'turn',
    ]);
    expect(freeTurnsQuad.turningMpCost).toBe(0);

    // (e) startedProne: true never drops standUp or emits non-0-based steps.
    const startedProneQuad = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 1,
      path: [ORIGIN, LATERAL_RIGHT],
      grid,
      startedProne: true,
      movementCapability: {
        walkMP: 4,
        runMP: 6,
        jumpMP: 0,
        mekLegProfile: 'quad',
      },
      movementContext: {
        declaredMovementType: MovementType.Walk,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(startedProneQuad.steps[0]).toMatchObject({
      kind: 'standUp',
      index: 0,
    });
    expect(startedProneQuad.steps.map((s) => s.index)).toEqual(
      startedProneQuad.steps.map((_, i) => i),
    );
  });

  it('L4: normalizes step-1 context for lateral water runs while respecting explicit isFirstStep=false and preserving historical fallback', () => {
    const waterGrid = makeGrid({ [coordToKey(LATERAL_RIGHT)]: WATER_1 });

    // Caller omits isFirstStep (matching movementCommit.ts): step-1 Run lateral into water-1 costs 2+1=3 MP.
    const step1WaterRun = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Run,
      mpUsed: 3,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: waterGrid,
      movementCapability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      movementContext: {
        declaredMovementType: MovementType.Run,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(step1WaterRun.steps).toEqual([
      expect.objectContaining({
        kind: 'lateral',
        index: 0,
        direction: 'right',
        mpCost: 3,
      }),
    ]);

    // Explicit isFirstStep: false blocks later-step running into water -> falls back to turn-forward-turn.
    const laterStepWaterRun = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Run,
      mpUsed: 3,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: waterGrid,
      movementCapability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      movementContext: {
        declaredMovementType: MovementType.Run,
        isFirstStep: false,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(laterStepWaterRun.steps.map((s) => s.kind)).toEqual([
      'turn',
      'forward',
      'turn',
    ]);

    // Historical fallback (movementContext omitted): preserves biped and quad MP-based lateral classification.
    const legacyBiped = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 2,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: makeGrid(),
    });
    expect(legacyBiped.steps.map((s) => s.kind)).toEqual(['lateral']);

    const legacyQuadWoods = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 2,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: makeGrid({ [coordToKey(LATERAL_RIGHT)]: TerrainType.LightWoods }),
      movementCapability: {
        walkMP: 4,
        runMP: 6,
        jumpMP: 0,
        mekLegProfile: 'quad',
      },
    });
    expect(legacyQuadWoods.steps.map((s) => s.kind)).toEqual(['lateral']);
  });
});

describe('L5: SimulationRunner request/commit end-to-end lateral terrain PSRs, order & dice counts', () => {
  it('L5a: MA step-1 Run lateral shift from pavement into depth-1 water with damaged gyro emits lateral step, RunningDamagedGyro then EnteringWater, zero phantom Skidding, and 0 dice rolls during commit', () => {
    const grid = makeGrid({
      [coordToKey(ORIGIN)]: TerrainType.Pavement,
      [coordToKey(LATERAL_RIGHT)]: WATER_1,
    });
    const random = new SeededRandom(12345);
    const rngSpy = jest.spyOn(random, 'next');
    const { events } = runScriptedMove(
      grid,
      LATERAL_RIGHT,
      {
        facing: Facing.North,
        secondaryFacing: Facing.North,
        abilities: ['maneuvering_ace'],
        componentDamage: { ...DEFAULT_COMPONENT_DAMAGE, gyroHits: 1 },
      },
      {
        movementType: MovementType.Run,
        facing: Facing.North,
        capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
        random,
      },
    );

    const declared = events.find(
      (event) => event.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload | undefined;
    expect(declared).toMatchObject({
      mpUsed: 3,
      turningMpCost: 0,
    });
    expect(declared?.steps).toEqual([
      expect.objectContaining({
        kind: 'lateral',
        index: 0,
        direction: 'right',
        to: LATERAL_RIGHT,
        mpCost: 3,
      }),
    ]);
    expect(psrRecords(events)).toEqual([
      {
        reasonCode: PSRTrigger.RunningDamagedGyro,
        additionalModifier: 0,
        triggerSource: 'movement-step:0',
      },
      {
        reasonCode: PSRTrigger.EnteringWater,
        additionalModifier: -1,
        triggerSource: 'movement-step:0',
      },
    ]);
    expect(rngSpy).toHaveBeenCalledTimes(0);
  });

  it('L5b: non-MA commitValidatedMovement with startsAfterStanding=true on pavement/ice keeps turn-forward-turn and emits expected Skidding / double Ice PSRs', () => {
    const makeState = (): {
      state: IGameState;
      unit: IGameState['units'][string];
    } => {
      const unit = {
        ...createMinimalUnitState('u1', GameSide.Player, ORIGIN),
        facing: Facing.North,
        secondaryFacing: Facing.North,
      };
      return {
        unit,
        state: {
          gameId: 'sim-lateral-disambig',
          turn: 1,
          phase: GamePhase.Movement,
          status: GameStatus.Active,
          units: { u1: unit },
          initiativeWinner: GameSide.Player,
          firstMover: GameSide.Player,
          activationIndex: 0,
          turnEvents: [],
        },
      };
    };

    // Target pavement (Run, mpCost: 2 = 0 free turn + 1 entry + 1 final turn): must keep final turn and Skidding PSR.
    const pavementEvents: IGameEvent[] = [];
    const { state: pavementState, unit: pavementUnit } = makeState();
    commitValidatedMovement({
      currentState: pavementState,
      events: pavementEvents,
      gameId: 'sim-lateral-disambig',
      grid: makeGrid({ [coordToKey(LATERAL_RIGHT)]: TerrainType.Pavement }),
      unitId: 'u1',
      unit: pavementUnit,
      payload: {
        unitId: 'u1',
        from: ORIGIN,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Run,
        mpUsed: 2,
        heatGenerated: 2,
      },
      validationCapability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      mpCost: 2,
      heatGenerated: 2,
      path: [ORIGIN, LATERAL_RIGHT],
      startsAfterStanding: true,
      d6Roller: () => 6,
    });
    const pavementDeclared = pavementEvents.find(
      (event) => event.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(pavementDeclared.steps?.map((s) => s.kind)).toEqual([
      'turn',
      'forward',
      'turn',
    ]);
    expect(psrRecords(pavementEvents)).toEqual([
      {
        reasonCode: PSRTrigger.Skidding,
        additionalModifier: -1,
        triggerSource: 'movement-step:2',
      },
    ]);

    // Target ice (Walk, mpCost: 2): entering ice + turning on ice = 2 MovingOnIce PSRs.
    const iceEvents: IGameEvent[] = [];
    const { state: iceState, unit: iceUnit } = makeState();
    commitValidatedMovement({
      currentState: iceState,
      events: iceEvents,
      gameId: 'sim-lateral-disambig',
      grid: makeGrid({ [coordToKey(LATERAL_RIGHT)]: TerrainType.Ice }),
      unitId: 'u1',
      unit: iceUnit,
      payload: {
        unitId: 'u1',
        from: ORIGIN,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        mpUsed: 2,
        heatGenerated: 1,
      },
      validationCapability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      mpCost: 2,
      heatGenerated: 1,
      path: [ORIGIN, LATERAL_RIGHT],
      startsAfterStanding: true,
      d6Roller: () => 6,
    });
    expect(psrRecords(iceEvents)).toEqual([
      {
        reasonCode: PSRTrigger.MovingOnIce,
        additionalModifier: 0,
        triggerSource: 'movement-step:1',
      },
      {
        reasonCode: PSRTrigger.MovingOnIce,
        additionalModifier: 0,
        triggerSource: 'movement-step:2',
      },
    ]);
  });

  it('L5c: minefield entry on a lateral step consumes exactly 2 d6 rolls while terrain PSR queueing consumes 0', () => {
    const grid = makeGrid({
      [coordToKey(LATERAL_RIGHT)]: TerrainType.Mines,
    });
    const random = new SeededRandom(12345);
    const rngSpy = jest.spyOn(random, 'next').mockReturnValue(0);
    const { events } = runScriptedMove(
      grid,
      LATERAL_RIGHT,
      {
        facing: Facing.North,
        secondaryFacing: Facing.North,
        abilities: ['maneuvering_ace'],
      },
      {
        movementType: MovementType.Walk,
        facing: Facing.North,
        capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
        random,
      },
    );

    const declared = events.find(
      (event) => event.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(declared.steps?.map((s) => s.kind)).toEqual(['lateral']);
    expect(rngSpy).toHaveBeenCalledTimes(2);
  });
});

describe('L6: InteractiveSession & gameSessionMovementTerrain request/commit, PSR order, sessionUnit abilities & dice counts', () => {
  it('L6a: real MA lateral shift into water-1 from pavement with damaged gyro emits RunningDamagedGyro then EnteringWater (no Skidding) and consumes exact 2d6 rolls on PSR resolution', () => {
    let session = sessionAtMovement({ abilities: ['maneuvering_ace'] });
    const baseUnit = session.currentState.units.m1;
    const from = baseUnit.position;
    const facing = baseUnit.facing;
    const target = {
      q: from.q + AXIAL_DIRECTION_DELTAS[((facing + 1) % 6) as Facing].q,
      r: from.r + AXIAL_DIRECTION_DELTAS[((facing + 1) % 6) as Facing].r,
    };
    const grid = makeGrid({
      [coordToKey(from)]: TerrainType.Pavement,
      [coordToKey(target)]: WATER_1,
    });
    const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };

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
    const damagedMover = {
      ...baseUnit,
      componentDamage: {
        ...(baseUnit.componentDamage ?? DEFAULT_COMPONENT_DAMAGE),
        gyroHits: 1,
        engineHits: 0,
        sensorHits: 0,
      },
    };

    const terrainEvents = buildInteractiveMovementTerrainEvents(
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
    expect(psrRecords(terrainEvents)).toEqual([
      {
        reasonCode: PSRTrigger.RunningDamagedGyro,
        additionalModifier: 0,
        triggerSource: 'movement-step:0',
      },
      {
        reasonCode: PSRTrigger.EnteringWater,
        additionalModifier: -1,
        triggerSource: 'movement-step:0',
      },
    ]);

    // Verify end-to-end append + resolvePendingPSRs dice counts:
    // 1. Water depth 1 (non-auto-fail) -> 2 d6 draws (createD6Roller draws 1 d6 per call).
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
    session = appendInteractiveMovementTerrainEffects(session, {
      grid,
      unitId: 'm1',
      fromFacing: facing,
      capability,
      d6Roller: () => 1,
    });
    expect(psrRecords(session.events.slice(beforeTerrain))).toEqual([
      {
        reasonCode: PSRTrigger.EnteringWater,
        additionalModifier: -1,
        triggerSource: 'movement-step:0',
      },
    ]);
    const waterDiceRoller = jest.fn(fixed2d6(12));
    resolvePendingPSRs(session, waterDiceRoller);
    expect(waterDiceRoller).toHaveBeenCalledTimes(2);

    // 2. Depth-2 swamp (quicksand, automaticFailure) on lateral shift:
    // resolution retains 2d6 dice draw count while projecting automaticFailure + stuck.
    let quicksandSession = sessionAtMovement({
      abilities: ['maneuvering_ace'],
    });
    const qFrom = quicksandSession.currentState.units.m1.position;
    const qFacing = quicksandSession.currentState.units.m1.facing;
    const qTarget = {
      q: qFrom.q + AXIAL_DIRECTION_DELTAS[((qFacing + 1) % 6) as Facing].q,
      r: qFrom.r + AXIAL_DIRECTION_DELTAS[((qFacing + 1) % 6) as Facing].r,
    };
    const quicksandGrid = makeGrid({
      [coordToKey(qTarget)]: features({ type: TerrainType.Swamp, level: 2 }),
    });
    // Swamp entry (2) + biped lateral surcharge (1) = 3 MP.
    quicksandSession = declareMovement(
      quicksandSession,
      'm1',
      qFrom,
      qTarget,
      qFacing,
      MovementType.Walk,
      3,
      1,
      [qFrom, qTarget],
    );
    quicksandSession = appendInteractiveMovementTerrainEffects(
      quicksandSession,
      {
        grid: quicksandGrid,
        unitId: 'm1',
        fromFacing: qFacing,
        capability,
        d6Roller: () => 1,
      },
    );
    const quicksandDiceRoller = jest.fn(fixed2d6(12));
    const resolvedQuicksand = resolvePendingPSRs(
      quicksandSession,
      quicksandDiceRoller,
    );
    expect(quicksandDiceRoller).toHaveBeenCalledTimes(2);
    expect(resolvedQuicksand.currentState.units.m1.isStuck).toBe(true);
    expect(
      resolvedQuicksand.events.some(
        (event) =>
          event.type === GameEventType.PSRResolved &&
          (event.payload as { automaticFailure?: boolean }).automaticFailure ===
            true,
      ),
    ).toBe(true);
  });

  it('L6b: an interactive Maneuvering Ace walk enters water on the first lateral step', () => {
    const session = sessionAtMovement({ abilities: ['maneuvering_ace'] });
    const unit = session.currentState.units.m1;
    const from = unit.position;
    const facing = unit.facing;
    const target = {
      q: from.q + AXIAL_DIRECTION_DELTAS[((facing + 1) % 6) as Facing].q,
      r: from.r + AXIAL_DIRECTION_DELTAS[((facing + 1) % 6) as Facing].r,
    };
    const grid = makeGrid({ [coordToKey(target)]: WATER_1 });
    const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };

    const moved = applyInteractiveSessionMovement({
      session,
      grid,
      movementByUnit: new Map([['m1', capability]]),
      unitId: 'm1',
      to: target,
      facing,
      movementType: MovementType.Walk,
    });
    const newEvents = moved.events.slice(session.events.length);
    const declared = newEvents.find(
      (event) => event.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    // Depth-one water costs 2 MP plus the biped's 1 MP lateral surcharge.
    expect(declared).toMatchObject({ mpUsed: 3, path: [from, target], facing });
    expect(psrRecords(newEvents)).toEqual([
      {
        reasonCode: PSRTrigger.EnteringWater,
        additionalModifier: -1,
        triggerSource: 'movement-step:0',
      },
    ]);
  });

  it('L6c: gameSessionMovementTerrain blocks false lateral on non-MA post-stand pavement run and falls back to session.units abilities when mover.abilities is undefined', () => {
    // Non-MA biped after standalone UnitStood with mpUsed=2 into target Pavement (Run):
    // must NOT match lateralCost=2; must emit Skidding @ movement-step:2.
    let session = sessionAtMovement();
    const from = session.currentState.units.m1.position;
    const facing = session.currentState.units.m1.facing;
    const target = {
      q: from.q + AXIAL_DIRECTION_DELTAS[((facing + 1) % 6) as Facing].q,
      r: from.r + AXIAL_DIRECTION_DELTAS[((facing + 1) % 6) as Facing].r,
    };
    const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };
    session = appendEvent(
      session,
      createUnitFellEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        GamePhase.Movement,
        'm1',
        0,
        0,
        facing,
        'test fall',
      ),
    );
    session = attemptStandUp(session, 'm1', fixed2d6(12), 'normal', capability);

    const pavementGrid = makeGrid({
      [coordToKey(target)]: TerrainType.Pavement,
    });
    const events = buildInteractiveMovementTerrainEvents(
      session,
      {
        grid: pavementGrid,
        declared: {
          unitId: 'm1',
          from,
          to: target,
          facing,
          movementType: MovementType.Run,
          mpUsed: 2,
          heatGenerated: 2,
          path: [from, target],
        },
        fromFacing: facing,
        mover: session.currentState.units.m1,
        capability,
      },
      session.events.length,
    );
    expect(psrRecords(events)).toEqual([
      {
        reasonCode: PSRTrigger.Skidding,
        additionalModifier: -1,
        triggerSource: 'movement-step:2',
      },
    ]);

    // When mover.abilities is undefined but session.units carries maneuvering_ace,
    // a real MA lateral shift from pavement into water-1 emits EnteringWater (step 0) and no Skidding.
    const maSession = sessionAtMovement({ abilities: ['maneuvering_ace'] });
    const maUnit = maSession.currentState.units.m1;
    const maFrom = maUnit.position;
    const maFacing = maUnit.facing;
    const maTarget = {
      q: maFrom.q + AXIAL_DIRECTION_DELTAS[((maFacing + 1) % 6) as Facing].q,
      r: maFrom.r + AXIAL_DIRECTION_DELTAS[((maFacing + 1) % 6) as Facing].r,
    };
    const { abilities: _omitted, ...moverWithoutAbilities } = maUnit;
    const maEvents = buildInteractiveMovementTerrainEvents(
      maSession,
      {
        grid: makeGrid({
          [coordToKey(maFrom)]: TerrainType.Pavement,
          [coordToKey(maTarget)]: WATER_1,
        }),
        declared: {
          unitId: 'm1',
          from: maFrom,
          to: maTarget,
          facing: maFacing,
          movementType: MovementType.Run,
          mpUsed: 3,
          heatGenerated: 2,
          path: [maFrom, maTarget],
        },
        fromFacing: maFacing,
        mover: moverWithoutAbilities,
        capability,
      },
      maSession.events.length,
    );
    expect(psrRecords(maEvents)).toEqual([
      {
        reasonCode: PSRTrigger.EnteringWater,
        additionalModifier: -1,
        triggerSource: 'movement-step:0',
      },
    ]);
  });
});
