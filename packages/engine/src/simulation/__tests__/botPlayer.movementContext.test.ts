/**
 * Focused tests verifying `BotPlayer.playMovementPhase` and
 * `resolveBotMovementCostContext` (`BotPlayerMovementDecision.ts`) preserve
 * capability, environment, mode, and caller movement context without
 * discarding any fields, and agree with authoritative `planMovement`.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - Per-motive terrain legality & hex movement cost:
 *   `megamek/src/megamek/common/Hex.java:677-683`,
 *   `megamek/src/megamek/common/units/Terrain.java:404-465`,
 *   `megamek/src/megamek/common/units/Tank.java:780,831-934`,
 *   `megamek/src/megamek/common/moves/MoveStep.java:650-655,1745,3410`
 */

import { afterEach, describe, expect, it, jest } from '@jest/globals';

import {
  Facing,
  GameSide,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IUnitGameState,
} from '@/types/gameplay';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  planMovement,
  type IMovementCostContext,
} from '@/utils/gameplay/movement';
import { movementCostContextForCapability } from '@/utils/gameplay/movement/costContext';

import { BotPlayer } from '../ai/BotPlayer';
import { MoveAI } from '../ai/MoveAI';
import { SeededRandom } from '../core/SeededRandom';
import {
  createMinimalGrid,
  createMinimalUnitState,
  toAIUnitState,
} from '../runner/SimulationRunnerSupport';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const S1: IHexCoordinate = { q: 0, r: 1 };

function makeAIUnit(overrides: Partial<IUnitGameState> = {}) {
  return toAIUnitState({
    ...createMinimalUnitState('unit-1', GameSide.Player, ORIGIN),
    facing: Facing.South,
    secondaryFacing: Facing.South,
    ...overrides,
  });
}

function walledGrid(
  openHexes: Readonly<
    Record<string, { readonly terrain?: string; readonly elevation?: number }>
  >,
  radius = 3,
): IHexGrid {
  const base = createMinimalGrid(radius);
  const hexes = new Map(base.hexes);
  for (const [key, hex] of hexes.entries()) {
    hexes.set(key, { ...hex, terrain: '', elevation: 5 });
  }
  hexes.set(coordToKey(ORIGIN), {
    ...hexes.get(coordToKey(ORIGIN))!,
    terrain: '',
    elevation: 0,
  });
  for (const [key, patch] of Object.entries(openHexes)) {
    const existing = hexes.get(key);
    if (!existing) throw new Error(`Missing hex ${key}`);
    hexes.set(key, { ...existing, terrain: '', elevation: 0, ...patch });
  }
  return { ...base, hexes };
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('BotPlayer.playMovementPhase movement option & context preservation', () => {
  it('forwards full capability, environment, mode, optionalRules, and pilotAbilities to MoveAI.getValidMoves without clobbering defined capability fields', () => {
    const spy = jest.spyOn(MoveAI.prototype, 'getValidMoves');
    const grid = createMinimalGrid(3);
    const nightEnv = createEnvironmentalConditions({
      light: 'night',
    });
    const capability: IMovementCapability = {
      walkMP: 4,
      runMP: 4,
      jumpMP: 0,
      movementMode: 'tracked',
      movementTerrainProfile: 'infantry',
      pavementRoadBonusProfile: 'tacops_infantry',
      movementHeatProfile: 'none',
      unitHeight: 2,
      waterCapability: { fullyAmphibious: true },
      turnsAreFree: true,
    };
    const aiUnit = makeAIUnit({ abilities: ['tm_mountaineer'] });
    const bot = new BotPlayer(new SeededRandom(7));

    // Explicit undefined keys in caller context must NOT overwrite capability/unit fields.
    const callerContext: IMovementCostContext = {
      environmentalConditions: nightEnv,
      optionalRules: ['playtest2', 'tacopsinfpavebonus'],
      isFirstStep: true,
      unitHeight: undefined,
      waterCapability: undefined,
      movementTerrainProfile: undefined,
      pavementRoadBonusProfile: undefined,
      pilotAbilities: undefined,
    };

    bot.playMovementPhase(
      aiUnit,
      grid,
      capability,
      undefined,
      undefined,
      undefined,
      callerContext,
    );

    expect(spy).toHaveBeenCalledTimes(1);
    const [, , calledMode, calledCapability, calledContext, calledTurnOptions] =
      spy.mock.calls[0];
    expect(calledCapability).toEqual(capability);
    expect(calledContext).toEqual({
      declaredMovementType: calledMode,
      isFirstStep: true,
      movementTerrainProfile: 'infantry',
      pavementRoadBonusProfile: 'tacops_infantry',
      environmentalConditions: nightEnv,
      optionalRules: ['playtest2', 'tacopsinfpavebonus'],
      pilotAbilities: ['tm_mountaineer'],
      unitHeight: 2,
      waterCapability: { fullyAmphibious: true },
    });
    expect(calledTurnOptions).toMatchObject({
      turnRules: {
        turnsAreFree: true,
        onlyFirstOfConsecutiveTurnsCosts: false,
      },
    });
  });

  it('prices Night environmentalConditions (+2 MP/hex) in BotPlayer.playMovementPhase so every selected move matches planMovement', () => {
    const grid = createMinimalGrid(4);
    const walk4: IMovementCapability = { walkMP: 4, runMP: 4, jumpMP: 0 };
    const nightEnv = createEnvironmentalConditions({
      light: 'night',
    });
    const aiUnit = makeAIUnit();

    for (const seed of [1, 7, 13, 42]) {
      const event = new BotPlayer(new SeededRandom(seed)).playMovementPhase(
        aiUnit,
        grid,
        walk4,
        undefined,
        undefined,
        undefined,
        { environmentalConditions: nightEnv },
      );
      expect(event).not.toBeNull();
      const planned = planMovement({
        grid,
        position: {
          unitId: aiUnit.unitId,
          coord: aiUnit.position,
          facing: aiUnit.facing,
          prone: false,
        },
        destination: event!.payload.to,
        newFacing: event!.payload.facing as Facing,
        movementType: event!.payload.movementType,
        capability: walk4,
        environmentalConditions: nightEnv,
        movementContext: movementCostContextForCapability(
          event!.payload.movementType,
          walk4,
          { environmentalConditions: nightEnv },
        ),
      });
      expect(planned).toMatchObject({
        valid: true,
        mpCost: event!.payload.mpUsed,
      });
      expect(event!.payload.mpUsed).toBeLessThanOrEqual(4);
    }
  });

  it('honors optionalRules=["playtest2"] depth-2 water discount in BotPlayer.playMovementPhase', () => {
    const water2 = JSON.stringify([{ type: 'water', level: 2 }]);
    const grid = walledGrid({
      [coordToKey(S1)]: { terrain: water2, elevation: 0 },
    });
    const walk3: IMovementCapability = { walkMP: 3, runMP: 3, jumpMP: 0 };
    const aiUnit = makeAIUnit();

    // Without playtest2: depth-2 water costs 4 MP > Walk 3 -> no non-stationary move.
    expect(
      new BotPlayer(new SeededRandom(5)).playMovementPhase(aiUnit, grid, walk3),
    ).toBeNull();

    // With playtest2: depth-2 water costs 3 MP <= Walk 3 -> enters S1 at 3 MP.
    const withRule = new BotPlayer(new SeededRandom(5)).playMovementPhase(
      aiUnit,
      grid,
      walk3,
      undefined,
      undefined,
      undefined,
      { optionalRules: ['playtest2'] },
    );
    expect(withRule?.payload).toMatchObject({
      to: S1,
      facing: Facing.South,
      mpUsed: 3,
    });
  });

  it('preserves infantry terrain profile, amphibious tracked waterCapability, and naval unitHeight through BotPlayer.playMovementPhase', () => {
    const aiUnit = makeAIUnit();

    // Infantry light_woods at Walk 1.
    const woodsGrid = walledGrid({
      [coordToKey(S1)]: { terrain: 'light_woods', elevation: 0 },
    });
    const infantryCap: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementTerrainProfile: 'infantry',
      movementHeatProfile: 'none',
      turnsAreFree: true,
    };
    const infMove = new BotPlayer(new SeededRandom(9)).playMovementPhase(
      aiUnit,
      woodsGrid,
      infantryCap,
    );
    expect(infMove?.payload).toMatchObject({ to: S1, mpUsed: 1 });

    // Amphibious tracked vs dry tracked on depth-1 water at elevation -1.
    const water1 = JSON.stringify([{ type: 'water', level: 1 }]);
    const waterGrid = walledGrid({
      [coordToKey(S1)]: { terrain: water1, elevation: -1 },
    });
    const dryTankCap: IMovementCapability = {
      walkMP: 4,
      runMP: 4,
      jumpMP: 0,
      movementMode: 'tracked',
      movementHeatProfile: 'none',
    };
    expect(
      new BotPlayer(new SeededRandom(9)).playMovementPhase(
        aiUnit,
        waterGrid,
        dryTankCap,
      ),
    ).toBeNull();
    const amphibMove = new BotPlayer(new SeededRandom(9)).playMovementPhase(
      aiUnit,
      waterGrid,
      { ...dryTankCap, waterCapability: { fullyAmphibious: true } },
    );
    expect(amphibMove?.payload).toMatchObject({
      to: S1,
      facing: Facing.South,
      mpUsed: 4,
    });

    // Naval unitHeight bridge clearance.
    const waterWithLowBridge = JSON.stringify([
      { type: 'water', level: 1 },
      { type: 'bridge', level: 2 },
    ]);
    const bridgeGrid = walledGrid({
      [coordToKey(ORIGIN)]: { terrain: water1, elevation: 0 },
      [coordToKey(S1)]: { terrain: waterWithLowBridge, elevation: 0 },
    });
    const navalBase: IMovementCapability = {
      walkMP: 2,
      runMP: 2,
      jumpMP: 0,
      movementMode: 'naval',
      movementHeatProfile: 'none',
    };
    expect(
      new BotPlayer(new SeededRandom(9)).playMovementPhase(aiUnit, bridgeGrid, {
        ...navalBase,
        unitHeight: 2,
      }),
    ).toBeNull();
    const lowVesselMove = new BotPlayer(new SeededRandom(9)).playMovementPhase(
      aiUnit,
      bridgeGrid,
      { ...navalBase, unitHeight: 1 },
    );
    expect(lowVesselMove?.payload).toMatchObject({ to: S1 });
  });
});
