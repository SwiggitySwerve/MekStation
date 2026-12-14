/**
 * Focused tests for simulator movement validation, single-plan handoff,
 * authoritative path/context/turn-rule retention, explicit hull-down exit
 * emission + live/reducer consistency, and runner-to-BotPlayer context
 * threading (`movementUnitTurn.ts`, `movementCommit.ts`).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - Free turns & `hasJustStood`: `megamek/src/megamek/common/moves/TurnStep.java:76-79`
 * - Intact TripodMek consecutive turns & leg integrity:
 *   `megamek/src/megamek/common/moves/TurnStep.java:90-96`,
 *   `megamek/src/megamek/common/units/Mek.java:1397-1404`
 * - `GET_UP` sets `hasJustStood`, preserved across turns, cleared on hex entry:
 *   `megamek/src/megamek/common/moves/GetUpStep.java:61-64`,
 *   `megamek/src/megamek/common/moves/MoveStep.java:575,1002`
 * - Tanks clear `hullDown` on moving (`distance > 0`); Meks exit hull-down via
 *   `GET_UP`; jumping requires `!isProne() && !isHullDown()`:
 *   `megamek/src/megamek/common/moves/MoveStep.java:888-891,2276-2285,2441-2446,3177-3182`
 * - Per-motive terrain legality & cost context:
 *   `megamek/src/megamek/common/Hex.java:677-683`,
 *   `megamek/src/megamek/common/units/Terrain.java:404-465`,
 *   `megamek/src/megamek/common/units/Tank.java:780,831-934`,
 *   `megamek/src/megamek/common/moves/MoveStep.java:650-655,1745,3410`
 */

import { afterEach, describe, expect, it } from '@jest/globals';

import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
  type IGameEvent,
  type IGameState,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type ITurnStep,
  type IUnitGameState,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { applyEvent } from '@/utils/gameplay/gameState';
import { coordToKey } from '@/utils/gameplay/hexMath';
import * as movementValidation from '@/utils/gameplay/movement/validation';

jest.mock('@/utils/gameplay/movement/validation', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/movement/validation')
  >('@/utils/gameplay/movement/validation');
  const planMovement = jest.fn(
    (...args: Parameters<typeof actual.planMovement>) =>
      actual.planMovement(...args),
  );
  const validateMovement = jest.fn(
    (...args: Parameters<typeof actual.validateMovement>) => {
      const { path: _path, ...validation } = planMovement(...args);
      return validation;
    },
  );
  return {
    ...actual,
    planMovement,
    validateMovement,
  };
});

import { BotPlayer } from '../../ai/BotPlayer';
import { SeededRandom } from '../../core/SeededRandom';
import { runMovementUnitTurn } from '../phases/movementUnitTurn';
import {
  createMinimalGrid,
  createMinimalUnitState,
} from '../SimulationRunnerSupport';
import {
  expectSingleMovementInvalid,
  runScriptedMove,
  ScriptedMovePlayer,
} from './movementPhase.behavior.test-helpers';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const N1: IHexCoordinate = { q: 0, r: -1 };
const NE1: IHexCoordinate = { q: 1, r: -1 };
const S1: IHexCoordinate = { q: 0, r: 1 };
const S2: IHexCoordinate = { q: 0, r: 2 };
const SE1: IHexCoordinate = { q: 1, r: 0 };
const S1_SE: IHexCoordinate = { q: 1, r: 1 };

function gridWith(
  changes: Readonly<
    Record<string, { readonly terrain?: string; readonly elevation?: number }>
  >,
  radius = 4,
): IHexGrid {
  const base = createMinimalGrid(radius);
  const hexes = new Map(base.hexes);
  for (const [key, patch] of Object.entries(changes)) {
    const existing = hexes.get(key);
    if (!existing) throw new Error(`Missing hex ${key}`);
    hexes.set(key, { ...existing, ...patch });
  }
  return { ...base, hexes };
}

function twoCorridorGrid(): IHexGrid {
  const base = createMinimalGrid(4);
  const hexes = new Map(base.hexes);
  for (const [key, hex] of hexes.entries()) {
    hexes.set(key, { ...hex, terrain: '', elevation: 5 });
  }
  const open = (coord: IHexCoordinate, elevation: number): void => {
    const key = coordToKey(coord);
    const existing = hexes.get(key);
    if (!existing) throw new Error(`Missing hex ${key}`);
    hexes.set(key, { ...existing, terrain: '', elevation });
  };
  open(ORIGIN, 0);
  open(S2, 0);
  open(S1, 1);
  open(SE1, 0);
  open(S1_SE, 0);
  return { ...base, hexes };
}

function makeRunnerState(unitOverrides: Partial<IUnitGameState> = {}): {
  readonly state: IGameState;
  readonly unit: IUnitGameState;
} {
  const unit: IUnitGameState = {
    ...createMinimalUnitState('player-1', GameSide.Player, ORIGIN),
    facing: Facing.North,
    secondaryFacing: Facing.North,
    ...unitOverrides,
  };
  const state: IGameState = {
    gameId: 'runner-plan-commit-test',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: { 'player-1': unit },
    turnEvents: [],
  };
  return { state, unit };
}

function turnStepsOf(
  steps: readonly { readonly kind: string; readonly mpCost?: number }[],
): readonly ITurnStep[] {
  return steps.filter((step): step is ITurnStep => step.kind === 'turn');
}

afterEach(() => {
  jest.mocked(movementValidation.planMovement).mockClear();
  jest.restoreAllMocks();
});

describe('runMovementUnitTurn single planMovement call and authoritative commit handoff', () => {
  it('calls planMovement exactly once for a displacing turn-aware TripodMek corridor leg and preserves path and turn pricing', () => {
    const planSpy = jest.mocked(movementValidation.planMovement);
    planSpy.mockClear();
    const walk5: IMovementCapability = { walkMP: 5, runMP: 8, jumpMP: 0 };

    const { events } = runScriptedMove(
      twoCorridorGrid(),
      S2,
      { facing: Facing.North, secondaryFacing: Facing.North, isTripod: true },
      {
        movementType: MovementType.Walk,
        facing: Facing.South,
        capability: walk5,
      },
    );

    expect(planSpy).toHaveBeenCalledTimes(1);
    const declared = events.find(
      (e) => e.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(declared).toBeDefined();
    expect(declared.path).toEqual([ORIGIN, S1, S2]);
    expect(declared.mpUsed).toBe(5);
    expect(declared.turningMpCost).toBe(1);
    expect(turnStepsOf(declared.steps ?? []).map((s) => s.mpCost)).toEqual([
      1, 0, 0,
    ]);
  });

  it('calls planMovement exactly once even on a Maneuvering Ace lateral step where planMovement omits path', () => {
    const planSpy = jest.mocked(movementValidation.planMovement);
    planSpy.mockClear();
    const walk4: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };

    const { events } = runScriptedMove(
      createMinimalGrid(4),
      NE1,
      {
        facing: Facing.North,
        secondaryFacing: Facing.North,
        abilities: ['maneuvering_ace'],
      },
      {
        movementType: MovementType.Walk,
        facing: Facing.North,
        capability: walk4,
      },
    );

    expect(planSpy).toHaveBeenCalledTimes(1);
    const declared = events.find(
      (e) => e.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(declared).toBeDefined();
    expect(declared.mpUsed).toBe(2);
    expect(declared.to).toEqual(NE1);
    expect(declared.facing).toBe(Facing.North);
  });
});

describe('runMovementUnitTurn preserves capability, environmental, and optional-rule movementContext', () => {
  it('honors capability.movementTerrainProfile="infantry" woods discount during validation and commit', () => {
    const grid = gridWith({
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

    const { events } = runScriptedMove(
      grid,
      S1,
      {
        facing: Facing.North,
        secondaryFacing: Facing.North,
        unitType: UnitType.INFANTRY,
      },
      {
        movementType: MovementType.Walk,
        facing: Facing.South,
        capability: infantryCap,
      },
    );

    const declared = events.find(
      (e) => e.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(declared).toBeDefined();
    expect(declared.mpUsed).toBe(1);
    expect(declared.turningMpCost).toBe(0);
    expect(declared.path).toEqual([ORIGIN, S1]);
  });

  it('honors capability.waterCapability.fullyAmphibious for tracked vehicles during validation and commit', () => {
    const water1 = JSON.stringify([{ type: 'water', level: 1 }]);
    const grid = gridWith({
      [coordToKey(S1)]: { terrain: water1, elevation: -1 },
    });
    const amphibTankCap: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      movementMode: 'tracked',
      movementHeatProfile: 'none',
      waterCapability: { fullyAmphibious: true },
    };

    const { events } = runScriptedMove(
      grid,
      S1,
      {
        facing: Facing.South,
        secondaryFacing: Facing.South,
        unitType: UnitType.VEHICLE,
      },
      {
        movementType: MovementType.Walk,
        facing: Facing.South,
        capability: amphibTankCap,
      },
    );

    const declared = events.find(
      (e) => e.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(declared).toBeDefined();
    expect(declared.mpUsed).toBe(4);
    expect(declared.path).toEqual([ORIGIN, S1]);
  });

  it('honors optionalRules=["playtest2"] depth-2 water discount during validation and commit', () => {
    const water2 = JSON.stringify([{ type: 'water', level: 2 }]);
    const grid = gridWith({
      [coordToKey(S1)]: { terrain: water2, elevation: 0 },
    });
    const walk3: IMovementCapability = { walkMP: 3, runMP: 5, jumpMP: 0 };

    // Without playtest2: depth-2 water costs 1 + 3 = 4 MP > Walk 3 -> invalid.
    const withoutRule = runScriptedMove(
      grid,
      S1,
      { facing: Facing.South, secondaryFacing: Facing.South },
      {
        movementType: MovementType.Walk,
        facing: Facing.South,
        capability: walk3,
      },
    );
    expectSingleMovementInvalid(withoutRule.events, 'InsufficientMP');

    // With playtest2: depth-2 water costs 1 + 2 = 3 MP <= Walk 3 -> accepted.
    const withRule = runScriptedMove(
      grid,
      S1,
      { facing: Facing.South, secondaryFacing: Facing.South },
      {
        movementType: MovementType.Walk,
        facing: Facing.South,
        capability: walk3,
        optionalRules: ['playtest2'],
      },
    );
    const declared = withRule.events.find(
      (e) => e.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(declared).toBeDefined();
    expect(declared.mpUsed).toBe(3);
    expect(declared.path).toEqual([ORIGIN, S1]);
  });

  it('enforces capability.unitHeight for naval bridge clearance in runMovementUnitTurn', () => {
    const water1 = JSON.stringify([{ type: 'water', level: 1 }]);
    const waterWithLowBridge = JSON.stringify([
      { type: 'water', level: 1 },
      { type: 'bridge', level: 2 },
    ]);
    const grid = gridWith({
      [coordToKey(ORIGIN)]: { terrain: water1, elevation: 0 },
      [coordToKey(S1)]: { terrain: waterWithLowBridge, elevation: 0 },
    });
    const baseNavalCap: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 0,
      movementMode: 'naval',
      movementHeatProfile: 'none',
    };

    const low = runScriptedMove(
      grid,
      S1,
      {
        facing: Facing.South,
        secondaryFacing: Facing.South,
        unitType: UnitType.VEHICLE,
      },
      {
        movementType: MovementType.Walk,
        facing: Facing.South,
        capability: { ...baseNavalCap, unitHeight: 1 },
      },
    );
    expect(
      low.events.find((e) => e.type === GameEventType.MovementDeclared),
    ).toBeDefined();

    const tall = runScriptedMove(
      grid,
      S1,
      {
        facing: Facing.South,
        secondaryFacing: Facing.South,
        unitType: UnitType.VEHICLE,
      },
      {
        movementType: MovementType.Walk,
        facing: Facing.South,
        capability: { ...baseNavalCap, unitHeight: 2 },
      },
    );
    expectSingleMovementInvalid(tall.events, 'InvalidDestination');
  });
});

describe('Explicit hull-down exit fact and live/reducer consistency in runner commit', () => {
  it('emits explicit hullDownExitAttempt=true on Mek hull-down exit (displacing and same-hex) and Tank drive-out, keeping live and replayed state consistent', () => {
    const grid = createMinimalGrid(4);

    // 1. Mek displacing exit from hull-down (including hullDownEnteredBackwards).
    const mekSetup = makeRunnerState({
      hullDown: true,
      hullDownEnteredBackwards: true,
      prone: false,
    });
    const mekEvents: IGameEvent[] = [];
    const mekNext = runMovementUnitTurn({
      currentState: mekSetup.state,
      unitId: 'player-1',
      botPlayer: new ScriptedMovePlayer(
        'player-1',
        SE1,
        MovementType.Walk,
        Facing.Southeast,
      ),
      grid,
      events: mekEvents,
      gameId: mekSetup.state.gameId,
      movementCapabilitiesByUnit: new Map([
        ['player-1', { walkMP: 3, runMP: 5, jumpMP: 0 }],
      ]),
      d6Roller: () => 6,
    });
    const mekDeclared = mekEvents.find(
      (e) => e.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(mekDeclared.hullDownExitAttempt).toBe(true);
    expect(mekDeclared.turningMpCost).toBe(0);
    expect(mekNext.units['player-1'].hullDown).toBe(false);
    expect(mekNext.units['player-1'].hullDownEnteredBackwards).toBe(false);
    const mekReplayed = mekEvents.reduce(applyEvent, mekSetup.state);
    expect(mekReplayed.units['player-1'].hullDown).toBe(false);
    expect(mekReplayed.units['player-1'].hullDownEnteredBackwards).toBe(false);

    // 2. Mek same-hex turn exit from hull-down (GET_UP costs 2 MP, free initial turn).
    const mekTurnSetup = makeRunnerState({ hullDown: true, prone: false });
    const mekTurnEvents: IGameEvent[] = [];
    const mekTurnNext = runMovementUnitTurn({
      currentState: mekTurnSetup.state,
      unitId: 'player-1',
      botPlayer: new ScriptedMovePlayer(
        'player-1',
        ORIGIN,
        MovementType.Walk,
        Facing.South,
      ),
      grid,
      events: mekTurnEvents,
      gameId: mekTurnSetup.state.gameId,
      movementCapabilitiesByUnit: new Map([
        ['player-1', { walkMP: 2, runMP: 3, jumpMP: 0 }],
      ]),
      d6Roller: () => 6,
    });
    const mekTurnDeclared = mekTurnEvents.find(
      (e) => e.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(mekTurnDeclared.hullDownExitAttempt).toBe(true);
    expect(mekTurnDeclared.mpUsed).toBe(2);
    expect(mekTurnNext.units['player-1'].hullDown).toBe(false);
    expect(
      mekTurnEvents.reduce(applyEvent, mekTurnSetup.state).units['player-1']
        .hullDown,
    ).toBe(false);

    // 3. Tracked Tank drive-out from hull-down (MoveStep.java:888-891).
    const tankSetup = makeRunnerState({
      hullDown: true,
      prone: false,
      unitType: UnitType.VEHICLE,
    });
    const tankEvents: IGameEvent[] = [];
    const tankCap: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 0,
      movementMode: 'tracked',
      movementHeatProfile: 'none',
    };
    const tankNext = runMovementUnitTurn({
      currentState: tankSetup.state,
      unitId: 'player-1',
      botPlayer: new ScriptedMovePlayer(
        'player-1',
        N1,
        MovementType.Walk,
        Facing.North,
      ),
      grid,
      events: tankEvents,
      gameId: tankSetup.state.gameId,
      movementCapabilitiesByUnit: new Map([['player-1', tankCap]]),
      d6Roller: () => 6,
    });
    const tankDeclared = tankEvents.find(
      (e) => e.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(tankDeclared.hullDownExitAttempt).toBe(true);
    expect(tankDeclared.mpUsed).toBe(1);
    expect(tankNext.units['player-1'].hullDown).toBe(false);
    expect(
      tankEvents.reduce(applyEvent, tankSetup.state).units['player-1'].hullDown,
    ).toBe(false);

    // 4. Non-hull-down unit omits hullDownExitAttempt.
    const normalSetup = makeRunnerState({ prone: false });
    const normalEvents: IGameEvent[] = [];
    runMovementUnitTurn({
      currentState: normalSetup.state,
      unitId: 'player-1',
      botPlayer: new ScriptedMovePlayer(
        'player-1',
        N1,
        MovementType.Walk,
        Facing.North,
      ),
      grid,
      events: normalEvents,
      gameId: normalSetup.state.gameId,
      movementCapabilitiesByUnit: new Map([
        ['player-1', { walkMP: 4, runMP: 6, jumpMP: 0 }],
      ]),
      d6Roller: () => 6,
    });
    const normalDeclared = normalEvents.find(
      (e) => e.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect('hullDownExitAttempt' in normalDeclared).toBe(false);

    // 5. Stationary hull-down unit omits hullDownExitAttempt and stays hull-down in live & replay state.
    const stationarySetup = makeRunnerState({ hullDown: true, prone: false });
    const stationaryEvents: IGameEvent[] = [];
    const stationaryNext = runMovementUnitTurn({
      currentState: stationarySetup.state,
      unitId: 'player-1',
      botPlayer: new ScriptedMovePlayer(
        'player-1',
        ORIGIN,
        MovementType.Stationary,
        Facing.North,
      ),
      grid,
      events: stationaryEvents,
      gameId: stationarySetup.state.gameId,
      movementCapabilitiesByUnit: new Map([
        ['player-1', { walkMP: 4, runMP: 6, jumpMP: 0 }],
      ]),
      d6Roller: () => 6,
    });
    const stationaryDeclared = stationaryEvents.find(
      (e) => e.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect('hullDownExitAttempt' in stationaryDeclared).toBe(false);
    expect(stationaryNext.units['player-1'].hullDown).toBe(true);
    expect(
      stationaryEvents.reduce(applyEvent, stationarySetup.state).units[
        'player-1'
      ].hullDown,
    ).toBe(true);
  });

  it('rejects hull-down Jump per MegaMek MoveStep.java:2276-2285 and preserves hullDown in live and replayed state', () => {
    const grid = createMinimalGrid(4);
    const setup = makeRunnerState({ hullDown: true, prone: false });
    const events: IGameEvent[] = [];
    const next = runMovementUnitTurn({
      currentState: setup.state,
      unitId: 'player-1',
      botPlayer: new ScriptedMovePlayer(
        'player-1',
        N1,
        MovementType.Jump,
        Facing.North,
      ),
      grid,
      events,
      gameId: setup.state.gameId,
      movementCapabilitiesByUnit: new Map([
        ['player-1', { walkMP: 4, runMP: 6, jumpMP: 4 }],
      ]),
      d6Roller: () => 6,
    });

    expectSingleMovementInvalid(events, 'InvalidDestination');
    expect(next.units['player-1'].hullDown).toBe(true);
    expect(
      events.reduce(applyEvent, setup.state).units['player-1'].hullDown,
    ).toBe(true);
  });
});

describe('runMovementUnitTurn threads environmentalConditions and optionalRules into BotPlayer', () => {
  it('commits legal BotPlayer movement under Night lighting without MovementInvalid and calls planMovement once', () => {
    const planSpy = jest.mocked(movementValidation.planMovement);
    const grid = createMinimalGrid(4);
    const walk4: IMovementCapability = { walkMP: 4, runMP: 4, jumpMP: 0 };
    const nightEnv = createEnvironmentalConditions({
      light: 'night',
    });

    for (const seed of [1, 7, 19, 42]) {
      planSpy.mockClear();
      const setup = makeRunnerState();
      const events: IGameEvent[] = [];
      runMovementUnitTurn({
        currentState: setup.state,
        unitId: 'player-1',
        botPlayer: new BotPlayer(new SeededRandom(seed)),
        grid,
        events,
        gameId: setup.state.gameId,
        movementCapabilitiesByUnit: new Map([['player-1', walk4]]),
        environmentalConditions: nightEnv,
        d6Roller: () => 6,
      });

      expect(events).toHaveLength(1);
      expect(events[0].type).toBe(GameEventType.MovementDeclared);
      expect(
        (events[0].payload as IMovementDeclaredPayload).mpUsed,
      ).toBeLessThanOrEqual(4);
      expect(planSpy).toHaveBeenCalledTimes(1);
    }
  });
});
