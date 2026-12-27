/**
 * The Core water rules, a house rule: walking into water needs no piloting
 * roll and a 'Mech may run into water. MegaMek 48fcb2f64,
 * CoreRulesPSR.java:267-273 and CoreRulesMovement.java:60-83.
 */

import { describe, expect, it } from '@jest/globals';

import { commitValidatedMovement } from '@/simulation/runner/phases/movementCommit';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  PSRTrigger,
  type IGameEvent,
  type IPSRTriggeredPayload,
  type IGameSession,
  type IGameState,
  type IHexGrid,
  type IUnitGameState,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import { createGameSession, startGame } from '@/utils/gameplay/gameSession';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { planInteractiveMovementChecks } from '@/utils/gameplay/movement/interactiveMovementCheckPlan';
import { deriveReachableHexes } from '@/utils/gameplay/movement/reachable';
import {
  planDisplacementTerrainPSRs,
  planMovementTerrainEffects,
} from '@/utils/gameplay/movement/terrainPsrTriggers';

const CORE = ['core_water'];
const DRY = { q: 1, r: 0 };
const WET = { q: 2, r: 0 };
const PATH = [{ q: 0, r: 0 }, DRY, WET];
const STEPS = [
  { kind: 'forward', index: 0, from: PATH[0], to: DRY },
  { kind: 'forward', index: 1, from: DRY, to: WET },
];

function grid(): IHexGrid {
  const base = createHexGrid({ radius: 4 });
  const hex = base.hexes.get(coordToKey(WET));
  if (hex) {
    base.hexes.set(coordToKey(WET), {
      ...hex,
      terrain: JSON.stringify([{ type: TerrainType.Water, level: 1 }]),
    });
  }
  return base;
}

function mek(): IUnitGameState {
  const session = startGame(
    createGameSession(
      {
        mapRadius: 4,
        turnLimit: 0,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [turnUnit('p'), turnUnit('o')],
    ),
    GameSide.Player,
  );
  return {
    ...session.currentState.units.p,
    position: PATH[0],
    facing: Facing.Southeast,
  };
}

const waterRolls = (
  movementType: MovementType,
  optionalRules?: readonly string[],
) =>
  planMovementTerrainEffects({
    grid: grid(),
    unitId: 'p',
    unit: mek(),
    movementType,
    optionalRules,
    steps: STEPS,
  }).filter(
    (effect) =>
      effect.kind === 'psr' &&
      effect.psr.reasonCode === PSRTrigger.EnteringWater,
  ).length;

describe('Core water rules', () => {
  it('asks no roll of a walk into water, and still one of a run or jump', () => {
    expect(waterRolls(MovementType.Walk)).toBe(1);
    expect(waterRolls(MovementType.Walk, CORE)).toBe(0);
    expect(waterRolls(MovementType.Run, CORE)).toBe(1);
    expect(waterRolls(MovementType.Jump, CORE)).toBe(1);
  });

  it('lets a Mek run into water', () => {
    const wet = (optionalRules: readonly string[]) =>
      deriveReachableHexes(
        mek(),
        MovementType.Run,
        grid(),
        { walkMP: 5, runMP: 8, jumpMP: 0 },
        'normal',
        { optionalRules },
      ).find((hex) => hex.hex.q === WET.q && hex.hex.r === WET.r);
    expect(wet([])?.reachable ?? false).toBe(false);
    expect(wet(CORE)).toMatchObject({ reachable: true });
  });

  it('rolls for a unit shoved into water only if it did not walk', () => {
    const rolls = (movementThisTurn: MovementType) =>
      planDisplacementTerrainPSRs({
        grid: grid(),
        unitId: 'p',
        unit: { ...mek(), movementThisTurn },
        from: DRY,
        to: WET,
        optionalRules: CORE,
      }).length;
    expect(rolls(MovementType.Walk)).toBe(0);
    expect(rolls(MovementType.Stationary)).toBe(1);
  });

  it("is obeyed by the player's battle and its preview of rolls", () => {
    const queued = (optionalRules: readonly string[]) =>
      planInteractiveMovementChecks(
        {
          id: 'g',
          units: [],
          events: [],
          config: { optionalRules },
          currentState: {},
        } as unknown as IGameSession,
        {
          grid: grid(),
          mover: mek(),
          fromFacing: Facing.Southeast,
          declared: {
            unitId: 'p',
            from: PATH[0],
            to: WET,
            facing: Facing.Southeast,
            movementType: MovementType.Walk,
            path: PATH,
            mpUsed: 3,
            heatGenerated: 1,
          },
        },
        0,
      ).length;
    expect(queued([])).toBe(1);
    expect(queued(CORE)).toBe(0);
  });

  it('is obeyed by the simulator', () => {
    const unit = mek();
    const rolls = (optionalRules: readonly string[]) => {
      const events: IGameEvent[] = [];
      commitValidatedMovement({
        currentState: {
          turn: 1,
          units: { p: unit },
        } as unknown as IGameState,
        events,
        gameId: 'g',
        grid: grid(),
        unitId: 'p',
        unit,
        payload: {
          unitId: 'p',
          from: PATH[0],
          to: WET,
          facing: Facing.Southeast,
          movementType: MovementType.Walk,
          mpUsed: 3,
          heatGenerated: 1,
        },
        validationCapability: { walkMP: 5, runMP: 8, jumpMP: 0 },
        mpCost: 3,
        heatGenerated: 1,
        path: PATH,
        optionalRules,
        d6Roller: () => 6,
      });
      return events.filter(
        (event) =>
          event.type === GameEventType.PSRTriggered &&
          (event.payload as IPSRTriggeredPayload).reasonCode ===
            PSRTrigger.EnteringWater,
      ).length;
    };
    expect(rolls([])).toBe(1);
    expect(rolls(CORE)).toBe(0);
  });
});
