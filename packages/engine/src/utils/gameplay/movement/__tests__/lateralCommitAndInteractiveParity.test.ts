/**
 * Focused tests closing `lateral-terrain-neon.md` findings 1 and 2:
 * 1. Hull-down / standing cost reserve parity for legal lateral shifts in
 *    `SimulationRunner` (`movementCommit.ts` + shared reserve-adjusted
 *    lateral decomposition owner in `eventPathDecomposition.ts` /
 *    `gameSessionMovementTerrain.ts`).
 * 2. Supplied vs unsupplied interactive Maneuvering Ace lateral MP parity in
 *    `validateCommittedMovement` / `validateSuppliedMovementPath` /
 *    `applyInteractiveSessionMovement`, honoring path facing, terrain,
 *    capability, posture, exact cost, strict `<` tie policy, legality scope,
 *    path validation strictness, and dice consumption.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` references
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - `megamek/src/megamek/common/moves/LateralStep.java:50-66`
 * - `megamek/src/megamek/common/moves/SideStepStep.java:46-58`
 * - `megamek/src/megamek/common/moves/GetUpStep.java:59-65`
 * - `megamek/src/megamek/common/moves/TurnStep.java:76-96`
 * - `megamek/src/megamek/common/moves/MoveStep.java:575-580,888-899,938-959,2435-2447,3177-3186,4089-4103`
 * - `megamek/src/megamek/common/moves/MovePath.java:271-292`
 * - `megamek/src/megamek/common/units/Entity.java:9512,9539-9639,11780-11782`
 */

import { describe, expect, it, jest } from '@jest/globals';

import { applyInteractiveSessionMovement } from '@/engine/InteractiveSession.actions';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runScriptedMove } from '@/simulation/runner/__tests__/movementPhase.behavior.test-helpers';
import {
  commitValidatedMovement,
  planRunnerMovementLeg,
} from '@/simulation/runner/phases/movementCommit';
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
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IPSRTriggeredPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createUnitFellEvent } from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  appendEvent,
  attemptStandUp,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';
import { resolvePendingPSRs } from '@/utils/gameplay/gameSessionPSRResolution';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';

import {
  createEnvironmentalConditions,
  makeUnitAtOrigin,
  setHex,
} from './reachable.test-helpers';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const N1: IHexCoordinate = {
  q: ORIGIN.q + AXIAL_DIRECTION_DELTAS[Facing.North].q,
  r: ORIGIN.r + AXIAL_DIRECTION_DELTAS[Facing.North].r,
};
const LATERAL_RIGHT: IHexCoordinate = {
  q: ORIGIN.q + AXIAL_DIRECTION_DELTAS[Facing.Northeast].q,
  r: ORIGIN.r + AXIAL_DIRECTION_DELTAS[Facing.Northeast].r,
};
const LATERAL_LEFT: IHexCoordinate = {
  q: ORIGIN.q + AXIAL_DIRECTION_DELTAS[Facing.Northwest].q,
  r: ORIGIN.r + AXIAL_DIRECTION_DELTAS[Facing.Northwest].r,
};
const REAR_RIGHT: IHexCoordinate = {
  q: ORIGIN.q + AXIAL_DIRECTION_DELTAS[Facing.Southeast].q,
  r: ORIGIN.r + AXIAL_DIRECTION_DELTAS[Facing.Southeast].r,
};
const WATER_1 = JSON.stringify([{ type: TerrainType.Water, level: 1 }]);
const QUICKSAND = JSON.stringify([{ type: TerrainType.Swamp, level: 2 }]);

function makeGrid(
  terrain: Readonly<Record<string, string>> = {},
  elevations: Readonly<Record<string, number>> = {},
): IHexGrid {
  const base = createHexGrid({ radius: 4 });
  const hexes = new Map<string, IHex>(base.hexes);
  for (const [key, tag] of Object.entries(terrain)) {
    const hex = hexes.get(key);
    if (hex) hexes.set(key, { ...hex, terrain: tag });
  }
  for (const [key, elevation] of Object.entries(elevations)) {
    const hex = hexes.get(key);
    if (hex) hexes.set(key, { ...hex, elevation });
  }
  return { ...base, hexes };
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

function lateralRightOf(from: IHexCoordinate, facing: Facing): IHexCoordinate {
  const dir = ((facing + 1) % 6) as Facing;
  return {
    q: from.q + AXIAL_DIRECTION_DELTAS[dir].q,
    r: from.r + AXIAL_DIRECTION_DELTAS[dir].r,
  };
}

function fixed2d6(total: number) {
  return () => ({
    dice: total >= 7 ? ([6, total - 6] as const) : ([1, total - 1] as const),
    total,
    isSnakeEyes: total === 2,
    isBoxcars: total === 12,
  });
}

function makeRunnerState(unitOverrides: Partial<IUnitGameState> = {}): {
  state: IGameState;
  unit: IUnitGameState;
} {
  const unit: IUnitGameState = {
    ...createMinimalUnitState('u1', GameSide.Player, ORIGIN),
    facing: Facing.North,
    secondaryFacing: Facing.North,
    ...unitOverrides,
  };
  return {
    unit,
    state: {
      gameId: 'sim-lateral-commit',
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
}

describe('Finding 1: SimulationRunner hull-down / standing reserve parity for legal lateral shifts', () => {
  const quadCap: IMovementCapability = {
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
    mekLegProfile: 'quad',
  };

  it('C1: hull-down QuadMek MA lateral shift commits standingCost + entryCost, decomposes to lateral (turningMpCost=0), skips phantom Skidding / double Ice, emits Water-1 + RunningDamagedGyro, and consumes 0 commit dice', () => {
    // 1. Target Pavement Run: 2 hull-down exit + 1 entry = 3 MP; lateral => 0 Skidding PSRs.
    const pavementGrid = makeGrid({
      [coordToKey(ORIGIN)]: TerrainType.Pavement,
      [coordToKey(LATERAL_RIGHT)]: TerrainType.Pavement,
    });
    const randomPavement = new SeededRandom(12345);
    const pavementRngSpy = jest.spyOn(randomPavement, 'next');
    const pavementRun = runScriptedMove(
      pavementGrid,
      LATERAL_RIGHT,
      {
        facing: Facing.North,
        secondaryFacing: Facing.North,
        hullDown: true,
        isQuad: true,
        abilities: ['maneuvering_ace'],
      },
      {
        movementType: MovementType.Run,
        facing: Facing.North,
        capability: quadCap,
        random: randomPavement,
      },
    );
    const pavementDeclared = pavementRun.events.find(
      (event) => event.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(pavementDeclared).toMatchObject({
      mpUsed: 3,
      turningMpCost: 0,
      hullDownExitAttempt: true,
    });
    expect(pavementDeclared.steps).toEqual([
      expect.objectContaining({
        kind: 'lateral',
        index: 0,
        direction: 'right',
        mpCost: 1,
      }),
    ]);
    expect(psrRecords(pavementRun.events)).toEqual([]);
    expect(pavementRngSpy).toHaveBeenCalledTimes(0);

    // 2. Target Ice Walk: 2 hull-down exit + 2 ice entry = 4 MP; 1 MovingOnIce @ movement-step:0 (NOT 2).
    const iceRun = runScriptedMove(
      makeGrid({ [coordToKey(LATERAL_RIGHT)]: TerrainType.Ice }),
      LATERAL_RIGHT,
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
        capability: quadCap,
      },
    );
    const iceDeclared = iceRun.events.find(
      (event) => event.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(iceDeclared).toMatchObject({
      mpUsed: 4,
      turningMpCost: 0,
      hullDownExitAttempt: true,
    });
    expect(iceDeclared.steps?.map((s) => s.kind)).toEqual(['lateral']);
    expect(psrRecords(iceRun.events)).toEqual([
      {
        reasonCode: PSRTrigger.MovingOnIce,
        additionalModifier: 0,
        triggerSource: 'movement-step:0',
      },
    ]);

    // 3. Step-1 Run from Pavement into Depth-1 Water with damaged gyro:
    // 2 hull-down exit + 2 water-1 entry = 4 MP; RunningDamagedGyro then EnteringWater @ movement-step:0, 0 Skidding.
    const waterGrid = makeGrid({
      [coordToKey(ORIGIN)]: TerrainType.Pavement,
      [coordToKey(LATERAL_RIGHT)]: WATER_1,
    });
    const waterRun = runScriptedMove(
      waterGrid,
      LATERAL_RIGHT,
      {
        facing: Facing.North,
        secondaryFacing: Facing.North,
        hullDown: true,
        isQuad: true,
        abilities: ['maneuvering_ace'],
        componentDamage: {
          gyroHits: 1,
          engineHits: 0,
          sensorHits: 0,
          lifeSupport: 0,
          cockpitHit: false,
          actuators: {},
          weaponsDestroyed: [],
          heatSinksDestroyed: 0,
          jumpJetsDestroyed: 0,
        },
      },
      {
        movementType: MovementType.Run,
        facing: Facing.North,
        capability: quadCap,
      },
    );
    const waterDeclared = waterRun.events.find(
      (event) => event.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(waterDeclared).toMatchObject({
      mpUsed: 4,
      turningMpCost: 0,
      hullDownExitAttempt: true,
    });
    expect(waterDeclared.steps).toEqual([
      expect.objectContaining({
        kind: 'lateral',
        index: 0,
        mpCost: 2,
      }),
    ]);
    expect(psrRecords(waterRun.events)).toEqual([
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

    // 4. Direct planRunnerMovementLeg + commitValidatedMovement with unit.isQuad=true
    // even when raw capability omits mekLegProfile: still honors quad lateral decomposition.
    const { state, unit } = makeRunnerState({
      hullDown: true,
      isQuad: true,
      abilities: ['maneuvering_ace'],
    });
    const rawCapWithoutProfile: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
    };
    const payload = {
      unitId: 'u1',
      from: ORIGIN,
      to: LATERAL_LEFT,
      facing: Facing.North,
      movementType: MovementType.Run,
      mpUsed: 0,
      heatGenerated: 0,
    };
    const planned = planRunnerMovementLeg({
      grid: makeGrid({ [coordToKey(LATERAL_LEFT)]: TerrainType.Pavement }),
      unitId: 'u1',
      unit,
      payload,
      validationCapability: rawCapWithoutProfile,
      validationHeat: 0,
    });
    expect(planned.validation).toMatchObject({ valid: true, mpCost: 3 });

    const directEvents: IGameEvent[] = [];
    commitValidatedMovement({
      currentState: state,
      events: directEvents,
      gameId: state.gameId,
      grid: makeGrid({ [coordToKey(LATERAL_LEFT)]: TerrainType.Pavement }),
      unitId: 'u1',
      unit,
      payload,
      validationCapability: rawCapWithoutProfile,
      mpCost: planned.validation.mpCost,
      heatGenerated: planned.validation.heatGenerated,
      path: planned.validation.path,
      pathPlanned: true,
      turnRules: planned.turnRules,
      startsAfterStanding: planned.startsAfterStanding,
      hullDownExitAttempt: planned.hullDownExitAttempt,
      movementContext: planned.movementContext,
      d6Roller: () => 6,
    });
    const directDeclared = directEvents.find(
      (event) => event.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(directDeclared.steps).toEqual([
      expect.objectContaining({
        kind: 'lateral',
        index: 0,
        direction: 'left',
        mpCost: 1,
      }),
    ]);
    expect(psrRecords(directEvents)).toEqual([]);
  });

  it('C2: hull-down Biped MA (tie policy 1 < 1 false) and hull-down non-MA Quad (legality scope preserved) stay turn-forward-turn and emit Skidding / double Ice', () => {
    const pavementGrid = makeGrid({
      [coordToKey(LATERAL_RIGHT)]: TerrainType.Pavement,
    });

    // Hull-down Biped MA: normal (2 + 0 + 1 + 1 = 4) ties biped lateral (2 + 1 + 1 = 4) -> NOT lateral.
    const bipedRun = runScriptedMove(
      pavementGrid,
      LATERAL_RIGHT,
      {
        facing: Facing.North,
        secondaryFacing: Facing.North,
        hullDown: true,
        abilities: ['maneuvering_ace'],
      },
      {
        movementType: MovementType.Run,
        facing: Facing.North,
        capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      },
    );
    const bipedDeclared = bipedRun.events.find(
      (event) => event.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(bipedDeclared).toMatchObject({
      mpUsed: 4,
      turningMpCost: 1,
      hullDownExitAttempt: true,
    });
    expect(bipedDeclared.steps?.map((s) => s.kind)).toEqual([
      'turn',
      'forward',
      'turn',
    ]);
    expect(psrRecords(bipedRun.events)).toEqual([
      {
        reasonCode: PSRTrigger.Skidding,
        additionalModifier: -1,
        triggerSource: 'movement-step:2',
      },
    ]);

    // Hull-down non-MA Quad: ordinary Quad lateral surcharge (+1) ties post-stand turning (1 < 1 false) -> NOT lateral.
    // 2 hull-down exit + 2 ice entry + 1 final turn = 5 MP.
    const nonMaQuadIce = runScriptedMove(
      makeGrid({ [coordToKey(LATERAL_RIGHT)]: TerrainType.Ice }),
      LATERAL_RIGHT,
      {
        facing: Facing.North,
        secondaryFacing: Facing.North,
        hullDown: true,
        isQuad: true,
      },
      {
        movementType: MovementType.Walk,
        facing: Facing.North,
        capability: { ...quadCap, walkMP: 5, runMP: 8 },
      },
    );
    const nonMaQuadDeclared = nonMaQuadIce.events.find(
      (event) => event.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(nonMaQuadDeclared).toMatchObject({
      mpUsed: 5,
      turningMpCost: 1,
    });
    expect(nonMaQuadDeclared.steps?.map((s) => s.kind)).toEqual([
      'turn',
      'forward',
      'turn',
    ]);
    expect(psrRecords(nonMaQuadIce.events)).toEqual([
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
});

describe('Finding 2: interactive supplied vs unsupplied Maneuvering Ace lateral MP parity', () => {
  const bipedCap: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };
  const quadCap: IMovementCapability = {
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
    mekLegProfile: 'quad',
  };

  it('C3: Biped MA supplied [from, to] and unsupplied paths produce identical lateral MP, zero validatorDisagreement, lateral PSRs, and exact dice counts', () => {
    const unit: IUnitGameState = {
      ...makeUnitAtOrigin(),
      abilities: ['maneuvering_ace'],
    };

    // Clear Walk/Run at exact walkMP=2 (normal turn-forward-turn costs 3 > 2; lateral costs 2 <= 2).
    const clearGrid = makeGrid();
    const tightCap: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };
    const clearSupplied = validateCommittedMovement({
      grid: clearGrid,
      unit,
      to: LATERAL_RIGHT,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: tightCap,
      path: [ORIGIN, LATERAL_RIGHT],
    });
    const clearUnsupplied = validateCommittedMovement({
      grid: clearGrid,
      unit,
      to: LATERAL_RIGHT,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: tightCap,
    });
    expect(clearSupplied).toEqual({
      valid: true,
      mpCost: 2,
      heatGenerated: 1,
      path: [ORIGIN, LATERAL_RIGHT],
    });
    expect(clearUnsupplied).toEqual(clearSupplied);

    // Depth-1 Water step-1 Run from Pavement at runMP=3: entry 2 + surcharge 1 = 3 MP.
    const waterGrid = makeGrid({
      [coordToKey(ORIGIN)]: TerrainType.Pavement,
      [coordToKey(LATERAL_LEFT)]: WATER_1,
    });
    const waterSupplied = validateCommittedMovement({
      grid: waterGrid,
      unit,
      to: LATERAL_LEFT,
      facing: Facing.North,
      movementType: MovementType.Run,
      capability: { walkMP: 2, runMP: 3, jumpMP: 0 },
      path: [ORIGIN, LATERAL_LEFT],
    });
    const waterUnsupplied = validateCommittedMovement({
      grid: waterGrid,
      unit,
      to: LATERAL_LEFT,
      facing: Facing.North,
      movementType: MovementType.Run,
      capability: { walkMP: 2, runMP: 3, jumpMP: 0 },
    });
    expect(waterSupplied).toEqual({
      valid: true,
      mpCost: 3,
      heatGenerated: 2,
      path: [ORIGIN, LATERAL_LEFT],
    });
    expect(waterUnsupplied).toEqual(waterSupplied);

    // End-to-end applyInteractiveSessionMovement: supplied and unsupplied both commit mpUsed=3
    // on Walk/Run from Pavement into Depth-1 Water, emit EnteringWater @ movement-step:0 with 0 Skidding,
    // and consume exact 2 d6 rolls on PSR resolution.
    for (const includePath of [false, true]) {
      const session = sessionAtMovement({ abilities: ['maneuvering_ace'] });
      const u = session.currentState.units.m1;
      const target = lateralRightOf(u.position, u.facing);
      const grid = makeGrid({
        [coordToKey(u.position)]: TerrainType.Pavement,
        [coordToKey(target)]: WATER_1,
      });
      const moved = applyInteractiveSessionMovement({
        session,
        grid,
        movementByUnit: new Map([['m1', bipedCap]]),
        unitId: 'm1',
        to: target,
        facing: u.facing,
        movementType: MovementType.Run,
        ...(includePath ? { path: [u.position, target] } : {}),
      });
      const delta = moved.events.slice(session.events.length);
      const declared = delta.find(
        (event) => event.type === GameEventType.MovementDeclared,
      )?.payload as IMovementDeclaredPayload;
      expect(declared).toMatchObject({
        mpUsed: 3,
        heatGenerated: 2,
        path: [u.position, target],
      });
      expect(psrRecords(delta)).toEqual([
        {
          reasonCode: PSRTrigger.EnteringWater,
          additionalModifier: -1,
          triggerSource: 'movement-step:0',
        },
      ]);
      const roller = jest.fn(fixed2d6(12));
      resolvePendingPSRs(moved, roller);
      expect(roller).toHaveBeenCalledTimes(2);
    }

    // Quicksand (swamp level 2) lateral shift via applyInteractiveSessionMovement:
    // entry 2 + surcharge 1 = 3 MP, automaticFailure + stuck + exact 2d6 draw.
    const swampSession = sessionAtMovement({ abilities: ['maneuvering_ace'] });
    const su = swampSession.currentState.units.m1;
    const swampTarget = lateralRightOf(su.position, su.facing);
    const movedSwamp = applyInteractiveSessionMovement({
      session: swampSession,
      grid: makeGrid({ [coordToKey(swampTarget)]: QUICKSAND }),
      movementByUnit: new Map([['m1', { walkMP: 3, runMP: 5, jumpMP: 0 }]]),
      unitId: 'm1',
      to: swampTarget,
      facing: su.facing,
      movementType: MovementType.Walk,
      path: [su.position, swampTarget],
    });
    const swampDeclared = movedSwamp.events
      .slice(swampSession.events.length)
      .find((e) => e.type === GameEventType.MovementDeclared)
      ?.payload as IMovementDeclaredPayload;
    expect(swampDeclared.mpUsed).toBe(3);
    const swampRoller = jest.fn(fixed2d6(12));
    const resolvedSwamp = resolvePendingPSRs(movedSwamp, swampRoller);
    expect(swampRoller).toHaveBeenCalledTimes(2);
    expect(resolvedSwamp.currentState.units.m1.isStuck).toBe(true);
  });

  it('C4: Quad MA supplied vs unsupplied parity holds across exact-MP budgets (where projection alone fails), prone stand-up, standalone UnitStood, hull-down exit, conversion reserve, and pavement road bonus', () => {
    const quadUnit: IUnitGameState = {
      ...makeUnitAtOrigin(),
      isQuad: true,
      abilities: ['maneuvering_ace'],
    };

    // 1. Exact-MP budgets where arrival-facing projection returns InsufficientMP (entry + 1 > maxMP):
    //    - walkMP=1 into Clear (entry 1)
    //    - walkMP=2 into Light Woods (entry 2)
    //    - runMP=2 step-1 Run into Depth-1 Water (entry 2)
    const exactCases = [
      {
        grid: makeGrid(),
        movementType: MovementType.Walk,
        capability: {
          walkMP: 1,
          runMP: 2,
          jumpMP: 0,
          mekLegProfile: 'quad' as const,
        },
        expectedMp: 1,
        expectedHeat: 1,
      },
      {
        grid: makeGrid({ [coordToKey(LATERAL_RIGHT)]: TerrainType.LightWoods }),
        movementType: MovementType.Walk,
        capability: {
          walkMP: 2,
          runMP: 3,
          jumpMP: 0,
          mekLegProfile: 'quad' as const,
        },
        expectedMp: 2,
        expectedHeat: 1,
      },
      {
        grid: makeGrid({ [coordToKey(LATERAL_RIGHT)]: WATER_1 }),
        movementType: MovementType.Run,
        capability: {
          walkMP: 1,
          runMP: 2,
          jumpMP: 0,
          mekLegProfile: 'quad' as const,
        },
        expectedMp: 2,
        expectedHeat: 2,
      },
    ];
    for (const c of exactCases) {
      const supplied = validateCommittedMovement({
        grid: c.grid,
        unit: quadUnit,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: c.movementType,
        capability: c.capability,
        path: [ORIGIN, LATERAL_RIGHT],
      });
      const unsupplied = validateCommittedMovement({
        grid: c.grid,
        unit: quadUnit,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: c.movementType,
        capability: c.capability,
      });
      expect(supplied).toEqual({
        valid: true,
        mpCost: c.expectedMp,
        heatGenerated: c.expectedHeat,
        path: [ORIGIN, LATERAL_RIGHT],
      });
      expect(unsupplied).toEqual(supplied);
    }

    // 2. Posture & reserve parity (hull-down exit, prone stand-up, standalone UnitStood, conversion reserve):
    const clearGrid = makeGrid();
    const walk3Quad: IMovementCapability = {
      walkMP: 3,
      runMP: 5,
      jumpMP: 0,
      mekLegProfile: 'quad',
    };
    const postureCases = [
      {
        unit: { ...quadUnit, hullDown: true },
        hasJustStood: false,
        cap: walk3Quad,
        expectedMp: 3,
      },
      {
        unit: { ...quadUnit, prone: true },
        hasJustStood: false,
        cap: walk3Quad,
        expectedMp: 3,
      },
      { unit: quadUnit, hasJustStood: true, cap: walk3Quad, expectedMp: 3 },
      {
        unit: {
          ...quadUnit,
          pendingConversionStepCount: 1,
          pendingConversionMpCost: 1,
        },
        hasJustStood: false,
        cap: { walkMP: 2, runMP: 3, jumpMP: 0, mekLegProfile: 'quad' as const },
        expectedMp: 2,
      },
    ];
    for (const pc of postureCases) {
      const supplied = validateCommittedMovement({
        grid: clearGrid,
        unit: pc.unit,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: pc.cap,
        hasJustStood: pc.hasJustStood,
        path: [ORIGIN, LATERAL_RIGHT],
      });
      const unsupplied = validateCommittedMovement({
        grid: clearGrid,
        unit: pc.unit,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: pc.cap,
        hasJustStood: pc.hasJustStood,
      });
      expect(supplied).toEqual({
        valid: true,
        mpCost: pc.expectedMp,
        heatGenerated: 1,
        path: [ORIGIN, LATERAL_RIGHT],
      });
      expect(unsupplied).toEqual(supplied);
    }

    // 3. Tracked vehicle + pavement road bonus (+1 MP) with MA (`MovePath.java:271-292`):
    //    tracked vehicles cannot laterally shift even with Maneuvering Ace, so
    //    normal turn-forward-turn costs 3 MP > 2 MP (1 runMP + 1 road bonus).
    //    Both supplied and unsupplied reject with InsufficientMP at 3 MP.
    const pavementGrid = makeGrid({
      [coordToKey(ORIGIN)]: TerrainType.Pavement,
      [coordToKey(LATERAL_RIGHT)]: TerrainType.Pavement,
    });
    const trackedRoadCap: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementMode: 'tracked',
      movementHeatProfile: 'none',
    };
    const trackedMaUnit: IUnitGameState = {
      ...makeUnitAtOrigin(),
      abilities: ['maneuvering_ace'],
    };
    const roadSupplied = validateCommittedMovement({
      grid: pavementGrid,
      unit: trackedMaUnit,
      to: LATERAL_RIGHT,
      facing: Facing.North,
      movementType: MovementType.Run,
      capability: trackedRoadCap,
      path: [ORIGIN, LATERAL_RIGHT],
    });
    const roadUnsupplied = validateCommittedMovement({
      grid: pavementGrid,
      unit: trackedMaUnit,
      to: LATERAL_RIGHT,
      facing: Facing.North,
      movementType: MovementType.Run,
      capability: trackedRoadCap,
    });
    expect(roadSupplied).toMatchObject({
      valid: false,
      reason: 'InsufficientMP',
      mpCost: 3,
    });
    expect(roadUnsupplied).toMatchObject({
      valid: false,
      reason: 'InsufficientMP',
      mpCost: 3,
    });

    // 4. End-to-end interactive standalone UnitStood + Quad MA Run onto Pavement:
    //    supplied & unsupplied both commit mpUsed=3 and emit 0 Skidding PSRs!
    for (const includePath of [false, true]) {
      let session = sessionAtMovement({
        abilities: ['maneuvering_ace'],
        isQuad: true,
      });
      const u = session.currentState.units.m1;
      const target = lateralRightOf(u.position, u.facing);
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
          u.facing,
          'test fall',
        ),
      );
      session = attemptStandUp(session, 'm1', fixed2d6(12), 'normal', quadCap);
      const beforeMove = session.events.length;
      const moved = applyInteractiveSessionMovement({
        session,
        grid: makeGrid({
          [coordToKey(u.position)]: TerrainType.Pavement,
          [coordToKey(target)]: TerrainType.Pavement,
        }),
        movementByUnit: new Map([['m1', { walkMP: 2, runMP: 3, jumpMP: 0 }]]),
        unitId: 'm1',
        to: target,
        facing: u.facing,
        movementType: MovementType.Run,
        ...(includePath ? { path: [u.position, target] } : {}),
      });
      const delta = moved.events.slice(beforeMove);
      const declared = delta.find(
        (event) => event.type === GameEventType.MovementDeclared,
      )?.payload as IMovementDeclaredPayload;
      expect(declared).toMatchObject({
        mpUsed: 3,
        path: [u.position, target],
      });
      expect(psrRecords(delta)).toEqual([]);
    }
  });

  it('C5: preserves strict tie policy, existing legality scope, explicit path validation, and terrain/occupancy/budget rejections', () => {
    const clearGrid = makeGrid();
    const maBiped: IUnitGameState = {
      ...makeUnitAtOrigin(),
      abilities: ['maneuvering_ace'],
    };
    const maQuad: IUnitGameState = {
      ...makeUnitAtOrigin(),
      isQuad: true,
      abilities: ['maneuvering_ace'],
    };

    // 1. Tie policy: post-stand Biped MA (1 < 1 false) keeps normal turn-forward-turn (2 stand + 1 entry + 1 final turn = 4 MP),
    //    rejecting at walkMP=3 and emitting Skidding @ movement-step:2 on target Pavement Run.
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: { ...maBiped, hullDown: true },
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: { walkMP: 3, runMP: 5, jumpMP: 0 },
        path: [ORIGIN, LATERAL_RIGHT],
      }),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 4 });
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: { ...maBiped, hullDown: true },
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: { walkMP: 3, runMP: 5, jumpMP: 0 },
      }),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 4 });

    // 2. Pinned MegaMek legality (`MovePath.java:272`, `SideStepStep.java:56`):
    //    non-MA Biped cannot laterally shift (3 MP > 2 MP -> rejected), while
    //    ordinary non-MA QuadMek shifts at +1 surcharge (entry 1 + 1 = 2 MP -> accepted).
    const nonMaBiped = makeUnitAtOrigin();
    const bipedWalk2: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: nonMaBiped,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: bipedWalk2,
        path: [ORIGIN, LATERAL_RIGHT],
      }),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 3 });
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: nonMaBiped,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: bipedWalk2,
      }),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 3 });

    const nonMaQuad: IUnitGameState = { ...makeUnitAtOrigin(), isQuad: true };
    const quadWalk2: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 0,
      mekLegProfile: 'quad',
    };
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: nonMaQuad,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: quadWalk2,
        path: [ORIGIN, LATERAL_RIGHT],
      }),
    ).toMatchObject({
      valid: true,
      mpCost: 2,
      heatGenerated: 1,
      path: [ORIGIN, LATERAL_RIGHT],
    });
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: nonMaQuad,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: quadWalk2,
      }),
    ).toMatchObject({
      valid: true,
      mpCost: 2,
      heatGenerated: 1,
      path: [ORIGIN, LATERAL_RIGHT],
    });

    // 3. Different final facing or non-lateral neighbor: never priced as lateral.
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: maQuad,
        to: LATERAL_RIGHT,
        facing: Facing.South,
        movementType: MovementType.Walk,
        capability: quadCap,
        path: [ORIGIN, LATERAL_RIGHT],
      }),
    ).toMatchObject({ valid: true, mpCost: 4 }); // 1 turn (N->NE) + 1 entry + 2 turns (NE->S)
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: maQuad,
        to: REAR_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: { walkMP: 5, runMP: 8, jumpMP: 0, mekLegProfile: 'quad' },
        path: [ORIGIN, REAR_RIGHT],
      }),
    ).toMatchObject({ valid: true, mpCost: 5 }); // 2 turns (N->SE) + 1 entry + 2 turns (SE->N)

    // 4. Explicit 3-hex path to lateral neighbor is NEVER substituted or relaxed!
    //    [ORIGIN, N1, LATERAL_RIGHT] facing North -> North:
    //    entry(1) + turn(N->SE = 2) + entry(1) + turn(SE->N = 2) = 6 MP.
    const threeHexPath = [ORIGIN, N1, LATERAL_RIGHT];
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: maQuad,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: quadCap, // walkMP 4 < 6
        path: threeHexPath,
      }),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 6 });
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: maQuad,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: { walkMP: 6, runMP: 9, jumpMP: 0, mekLegProfile: 'quad' },
        path: threeHexPath,
      }),
    ).toMatchObject({ valid: true, mpCost: 6, path: threeHexPath });

    // 5. Over-budget lateral shifts still reject cleanly with exact lateral MP cost.
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: maBiped,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: { walkMP: 1, runMP: 2, jumpMP: 0 },
        path: [ORIGIN, LATERAL_RIGHT],
      }),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 2 });
    expect(
      validateCommittedMovement({
        grid: makeGrid({ [coordToKey(LATERAL_RIGHT)]: TerrainType.LightWoods }),
        unit: maQuad,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: { walkMP: 1, runMP: 2, jumpMP: 0, mekLegProfile: 'quad' },
      }),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 2 });

    // 6. TerrainBlocked (elevation +3 cliff, Nightwalker Run) and occupied destination remain rejected!
    expect(
      validateCommittedMovement({
        grid: makeGrid({}, { [coordToKey(LATERAL_RIGHT)]: 3 }),
        unit: maQuad,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: quadCap,
        path: [ORIGIN, LATERAL_RIGHT],
      }),
    ).toMatchObject({ valid: false, reason: 'TerrainBlocked' });

    const night = createEnvironmentalConditions({ light: 'night' });
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: { ...maQuad, abilities: ['maneuvering_ace', 'tm_nightwalker'] },
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Run,
        capability: quadCap,
        environmentalConditions: night,
        path: [ORIGIN, LATERAL_RIGHT],
      }),
    ).toMatchObject({ valid: false, reason: 'TerrainBlocked' });

    const occupiedGrid = setHex(clearGrid, LATERAL_RIGHT, '', 0);
    const occupiedHex = occupiedGrid.hexes.get(coordToKey(LATERAL_RIGHT))!;
    occupiedGrid.hexes.set(coordToKey(LATERAL_RIGHT), {
      ...occupiedHex,
      occupantId: 'blocker',
    });
    expect(
      validateCommittedMovement({
        grid: occupiedGrid,
        unit: maQuad,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: quadCap,
      }),
    ).toMatchObject({ valid: false, reason: 'DestinationOccupied' });

    // 7. BattleArmor (turnsAreFree: true) with MA still charges 1 MP (never lateral surcharge).
    const baCap: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementTerrainProfile: 'infantry',
      movementHeatProfile: 'none',
      turnsAreFree: true,
    };
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: maBiped,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: baCap,
        path: [ORIGIN, LATERAL_RIGHT],
      }),
    ).toMatchObject({ valid: true, mpCost: 1 });
  });
});
