/**
 * Focused tests for `runMovementUnitTurn` prone stand-up handling and hull-down
 * exit single-charge validation.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `GetUpStep.java:61-64`: stand-up costs `runMP == 1 ? 1 : 2` and sets `hasJustStood`.
 * - `MoveStep.java:2278`: jumping requires `!isProne()`.
 * - `MoveStep.java:2428-2431`: ground steps require `!entity.isStuck()` and `(tmpWalkMP > 0) || (runMPMax > 0)`.
 * - `MoveStep.java:2622-2633`: prone Mek with destroyed gyro cannot `GET_UP`.
 * - `MoveStep.java:2668-2676`, `Entity.java:9083-9089`: BipedMek with destroyed leg and both arms destroyed cannot `GET_UP`.
 * - `MoveStep.java:2680-2685`: 1-MP Mek (`runMP == 1`) can `GET_UP` when `!entity.isStuck()`.
 * - `MoveStep.java:3104-3114`: in-place `GET_UP` is not blocked by `isMovementPossible`.
 * - `MovePath.java:506-508`: stuck and prone entity cannot get up.
 * - `Mek.java:6997-7011`: prone Mek with 0 walk MP (even with jump jets) or destroyed gyro is immobilized.
 */

import { describe, expect, it } from '@jest/globals';

import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
  PSRTrigger,
  type IGameEvent,
  type IGameState,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IMovementInvalidPayload,
  type IPSRResolvedPayload,
  type IPSRTriggeredPayload,
  type IUnitGameState,
  type IUnitStoodPayload,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit';
import { applyEvent } from '@/utils/gameplay/gameState';

import { BotPlayer } from '../../ai/BotPlayer';
import { type IAIPlayer } from '../../ai/IAIPlayer';
import { SeededRandom } from '../../core/SeededRandom';
import { runMovementUnitTurn } from '../phases/movementUnitTurn';
import { DEFAULT_COMPONENT_DAMAGE } from '../SimulationRunnerConstants';
import {
  createMinimalGrid,
  createMinimalUnitState,
} from '../SimulationRunnerSupport';
import {
  ScriptedMovePlayer,
  setOccupant,
} from './movementPhase.behavior.test-helpers';

function fixedBotRandom(nextValue: number): SeededRandom {
  return {
    next: () => nextValue,
    nextInt: () => 0,
  } as unknown as SeededRandom;
}

function normalizeEvents(events: readonly IGameEvent[]) {
  return events.map(({ id: _id, timestamp: _timestamp, ...rest }) => rest);
}

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const S1: IHexCoordinate = { q: 0, r: 1 };
const S2: IHexCoordinate = { q: 0, r: 2 };
const SE1: IHexCoordinate = { q: 1, r: 0 };

function createUnitState(
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return {
    ...createMinimalUnitState('player-1', GameSide.Player, ORIGIN),
    facing: Facing.North,
    secondaryFacing: Facing.North,
    piloting: 5,
    ...overrides,
  };
}

function createTurnState(unit: IUnitGameState): IGameState {
  return {
    gameId: 'runner-stand-up-test',
    status: GameStatus.Active,
    turn: 2,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: {
      [unit.id]: unit,
    },
    turnEvents: [],
  };
}

function runSingleTurn(options: {
  readonly unitOverrides?: Partial<IUnitGameState>;
  readonly capability?: IMovementCapability;
  readonly botPlayer: IAIPlayer;
  readonly grid?: IHexGrid;
  readonly d6Roller?: () => number;
  readonly optionalRules?: readonly string[];
}): {
  readonly initial: IGameState;
  readonly next: IGameState;
  readonly events: IGameEvent[];
} {
  const unit = createUnitState(options.unitOverrides);
  const initial = createTurnState(unit);
  const events: IGameEvent[] = [];
  const next = runMovementUnitTurn({
    currentState: initial,
    unitId: unit.id,
    botPlayer: options.botPlayer,
    grid: options.grid ?? createMinimalGrid(4),
    events,
    gameId: initial.gameId,
    ...(options.capability
      ? {
          movementCapabilitiesByUnit: new Map([[unit.id, options.capability]]),
        }
      : {}),
    optionalRules: options.optionalRules,
    d6Roller: options.d6Roller ?? (() => 6),
  });
  return { initial, next, events };
}

function countingD6Roller(dieValue: number): {
  readonly roller: () => number;
  readonly calls: () => number;
} {
  let count = 0;
  return {
    roller: () => {
      count += 1;
      return dieValue;
    },
    calls: () => count,
  };
}

describe('runMovementUnitTurn prone stand-up handling', () => {
  it('stands up a prone Walk-2/Run-3 Mek when BotPlayer rolls Walk and returns null (0 remaining MP)', () => {
    const walk2Run3: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };
    // BotPlayer rolls >= 0.6 -> MovementType.Walk -> standingCost 2 leaves 0 MP -> null moveEvent.
    const bot = new BotPlayer(fixedBotRandom(0.8));
    const dice = countingD6Roller(6);

    const { initial, next, events } = runSingleTurn({
      unitOverrides: { prone: true },
      capability: walk2Run3,
      botPlayer: bot,
      d6Roller: dice.roller,
    });

    expect(dice.calls()).toBe(2);
    expect(events.map((event) => event.type)).toEqual([
      GameEventType.PSRTriggered,
      GameEventType.PSRResolved,
      GameEventType.UnitStood,
      GameEventType.MovementDeclared,
    ]);
    expect(events[0].payload as IPSRTriggeredPayload).toMatchObject({
      unitId: 'player-1',
      reasonCode: PSRTrigger.StandingUp,
    });
    expect(events[1].payload as IPSRResolvedPayload).toMatchObject({
      unitId: 'player-1',
      reasonCode: PSRTrigger.StandingUp,
      targetNumber: 5,
      roll: 12,
      passed: true,
    });
    expect(events[2].payload as IUnitStoodPayload).toMatchObject({
      unitId: 'player-1',
      roll: 12,
      targetNumber: 5,
    });
    expect(next.units['player-1'].prone).toBe(false);
    expect(next.units['player-1'].position).toEqual(ORIGIN);
    expect(next.units['player-1'].pendingPSRs ?? []).toEqual([]);

    // Event-owned stand resolution replays identically through applyEvent.
    const replayed = events.reduce(applyEvent, initial);
    expect(replayed.units['player-1'].prone).toBe(false);
    expect(replayed.units['player-1'].position).toEqual(ORIGIN);
    expect(replayed.units['player-1'].pendingPSRs ?? []).toEqual([]);
  });

  it('drops a prone Walk-2/Run-3 Mek again, with no movement, when stand-up PSR fails', () => {
    const walk2Run3: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };
    const bot = new BotPlayer(fixedBotRandom(0.8));
    const dice = countingD6Roller(1);

    const { initial, next, events } = runSingleTurn({
      unitOverrides: { prone: true },
      capability: walk2Run3,
      botPlayer: bot,
      d6Roller: dice.roller,
    });

    expect(events.slice(0, 3).map((event) => event.type)).toEqual([
      GameEventType.PSRTriggered,
      GameEventType.PSRResolved,
      GameEventType.MovementDeclared,
    ]);
    // The order of the try comes before the fall it leads to.
    expect(events[2].payload as IMovementDeclaredPayload).toMatchObject({
      standUpAttempt: true,
      standUpSucceeded: false,
      mpUsed: 2,
      hexesMoved: 0,
    });
    expect(events[3].type).toBe(GameEventType.UnitFell);
    expect(events.at(-1)).toMatchObject({
      type: GameEventType.PilotHit,
      payload: { source: 'fall', wounds: 1 },
    });
    const landed = events.reduce(applyEvent, initial).units['player-1'];
    expect(landed.armor).toEqual(next.units['player-1'].armor);
    expect(landed.pilotWounds).toBe(1);
    expect(events[1].payload as IPSRResolvedPayload).toMatchObject({
      unitId: 'player-1',
      reasonCode: PSRTrigger.StandingUp,
      roll: 2,
      passed: false,
    });
    expect(next.units['player-1'].prone).toBe(true);
    expect(next.units['player-1'].position).toEqual(ORIGIN);
  });

  it('stands up prone Walk-1/Run-2 and 1-MP (Walk-1/Run-1) Meks when BotPlayer yields no nonstationary moves', () => {
    const walk1Run2: IMovementCapability = { walkMP: 1, runMP: 2, jumpMP: 0 };
    const walk1Run1: IMovementCapability = { walkMP: 1, runMP: 1, jumpMP: 0 };

    const oneTwoWalk = runSingleTurn({
      unitOverrides: { prone: true },
      capability: walk1Run2,
      botPlayer: new BotPlayer(fixedBotRandom(0.8)),
      d6Roller: () => 6,
    });
    expect(oneTwoWalk.events.map((event) => event.type)).toEqual([
      GameEventType.PSRTriggered,
      GameEventType.PSRResolved,
      GameEventType.UnitStood,
      GameEventType.MovementDeclared,
    ]);
    expect(oneTwoWalk.next.units['player-1'].prone).toBe(false);
    expect(oneTwoWalk.next.units['player-1'].position).toEqual(ORIGIN);

    const oneTwoRun = runSingleTurn({
      unitOverrides: { prone: true },
      capability: walk1Run2,
      botPlayer: new BotPlayer(fixedBotRandom(0.3)),
      d6Roller: () => 6,
    });
    expect(oneTwoRun.events.map((event) => event.type)).toEqual([
      GameEventType.PSRTriggered,
      GameEventType.PSRResolved,
      GameEventType.UnitStood,
      GameEventType.MovementDeclared,
    ]);
    expect(oneTwoRun.next.units['player-1'].prone).toBe(false);

    const oneOne = runSingleTurn({
      unitOverrides: { prone: true },
      capability: walk1Run1,
      botPlayer: new BotPlayer(fixedBotRandom(0.8)),
      d6Roller: () => 6,
    });
    expect(oneOne.events.map((event) => event.type)).toEqual([
      GameEventType.PSRTriggered,
      GameEventType.PSRResolved,
      GameEventType.UnitStood,
      GameEventType.MovementDeclared,
    ]);
    expect(oneOne.next.units['player-1'].prone).toBe(false);
    expect(oneOne.next.units['player-1'].position).toEqual(ORIGIN);
  });

  it('stands up a prone Walk-4/Run-6 Mek in place when all adjacent hexes are occupied', () => {
    let grid = createMinimalGrid(3);
    const neighbors: readonly IHexCoordinate[] = [
      { q: 0, r: -1 },
      { q: 1, r: -1 },
      { q: 1, r: 0 },
      { q: 0, r: 1 },
      { q: -1, r: 1 },
      { q: -1, r: 0 },
    ];
    neighbors.forEach((coord, index) => {
      grid = setOccupant(grid, coord, `blocker-${index}`);
    });

    const { next, events } = runSingleTurn({
      unitOverrides: { prone: true },
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      botPlayer: new BotPlayer(fixedBotRandom(0.8)),
      grid,
      d6Roller: () => 6,
    });

    expect(events.map((event) => event.type)).toEqual([
      GameEventType.PSRTriggered,
      GameEventType.PSRResolved,
      GameEventType.UnitStood,
      GameEventType.MovementDeclared,
    ]);
    expect(next.units['player-1'].prone).toBe(false);
    expect(next.units['player-1'].position).toEqual(ORIGIN);
  });

  it('respects heat-adjusted ground MP and TSM when deciding whether a prone Mek can pay stand cost', () => {
    const walk2Run3: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };

    // Heat 5 (-1 walk -> effective 1/2): still has 2 Run MP >= 2 stand cost.
    const heat5 = runSingleTurn({
      unitOverrides: { prone: true, heat: 5 },
      capability: walk2Run3,
      botPlayer: new BotPlayer(fixedBotRandom(0.8)),
      d6Roller: () => 6,
    });
    expect(heat5.events.map((event) => event.type)).toEqual([
      GameEventType.PSRTriggered,
      GameEventType.PSRResolved,
      GameEventType.UnitStood,
      GameEventType.MovementDeclared,
    ]);
    expect(heat5.next.units['player-1'].prone).toBe(false);

    // Heat 10 (-2 walk -> effective 0/0): cannot pay stand cost even if BotPlayer rolled Run on unadjusted cap.
    const heat10Dice = countingD6Roller(6);
    const heat10 = runSingleTurn({
      unitOverrides: { prone: true, heat: 10 },
      capability: walk2Run3,
      botPlayer: new BotPlayer(fixedBotRandom(0.3)),
      d6Roller: heat10Dice.roller,
    });
    expect(heat10Dice.calls()).toBe(0);
    expect(heat10.events).toEqual([]);
    expect(heat10.next.units['player-1'].prone).toBe(true);
    expect(heat10.next.units['player-1'].position).toEqual(ORIGIN);

    // Heat 10 with active TSM (+2 walk cancels -2 heat -> effective 2/3): can stand.
    const heat10Tsm = runSingleTurn({
      unitOverrides: { prone: true, heat: 10, hasTSM: true },
      capability: walk2Run3,
      botPlayer: new BotPlayer(fixedBotRandom(0.8)),
      d6Roller: () => 6,
    });
    expect(heat10Tsm.events.map((event) => event.type)).toEqual([
      GameEventType.PSRTriggered,
      GameEventType.PSRResolved,
      GameEventType.UnitStood,
      GameEventType.MovementDeclared,
    ]);
    expect(heat10Tsm.next.units['player-1'].prone).toBe(false);
  });

  it('blocks phantom stand-up attempts and free movement for stuck prone Meks (even with jump unstick eligibility)', () => {
    const cap: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 4 };

    const botDice = countingD6Roller(6);
    const botRun = runSingleTurn({
      unitOverrides: {
        prone: true,
        isStuck: true,
        canUnstickByJumping: true,
      },
      capability: cap,
      botPlayer: new BotPlayer(fixedBotRandom(0.1)),
      d6Roller: botDice.roller,
    });
    expect(botDice.calls()).toBe(0);
    expect(botRun.events).toEqual([]);
    expect(botRun.next.units['player-1'].prone).toBe(true);
    expect(botRun.next.units['player-1'].isStuck).toBe(true);
    expect(botRun.next.units['player-1'].position).toEqual(ORIGIN);

    const scriptedDice = countingD6Roller(6);
    const scriptedJump = runSingleTurn({
      unitOverrides: {
        prone: true,
        isStuck: true,
        canUnstickByJumping: true,
      },
      capability: cap,
      botPlayer: new ScriptedMovePlayer('player-1', S1, MovementType.Jump),
      d6Roller: scriptedDice.roller,
    });
    expect(scriptedDice.calls()).toBe(0);
    expect(scriptedJump.events).toEqual([]);
    expect(scriptedJump.next.units['player-1'].prone).toBe(true);
    expect(scriptedJump.next.units['player-1'].position).toEqual(ORIGIN);
  });

  it('blocks phantom stand-up attempts and prone jumping for 0-ground-MP Meks with jump jets', () => {
    const zeroGroundWithJump: IMovementCapability = {
      walkMP: 0,
      runMP: 0,
      jumpMP: 4,
    };

    const botDice = countingD6Roller(6);
    // roll < 0.2 -> BotPlayer chooses Jump when jumpMP > 0.
    const botRun = runSingleTurn({
      unitOverrides: { prone: true },
      capability: zeroGroundWithJump,
      botPlayer: new BotPlayer(fixedBotRandom(0.1)),
      d6Roller: botDice.roller,
    });
    expect(botDice.calls()).toBe(0);
    expect(botRun.events).toEqual([]);
    expect(botRun.next.units['player-1'].prone).toBe(true);
    expect(botRun.next.units['player-1'].position).toEqual(ORIGIN);
  });

  it('blocks phantom stand-up attempts for destroyed gyro and destroyed leg+arms, while allowing heavy-duty 2-hit gyro and intact-arm controls', () => {
    const walk4: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };

    // Destroyed standard gyro (2 hits): impossible to stand.
    const gyroDice = countingD6Roller(6);
    const destroyedGyro = runSingleTurn({
      unitOverrides: {
        prone: true,
        componentDamage: { ...DEFAULT_COMPONENT_DAMAGE, gyroHits: 2 },
      },
      capability: walk4,
      botPlayer: new BotPlayer(fixedBotRandom(0.8)),
      d6Roller: gyroDice.roller,
    });
    expect(gyroDice.calls()).toBe(0);
    expect(destroyedGyro.events).toEqual([]);
    expect(destroyedGyro.next.units['player-1'].prone).toBe(true);

    // Control: heavy-duty gyro with 2 hits is NOT destroyed (needs 3 hits) -> can attempt stand.
    const heavyDuty = runSingleTurn({
      unitOverrides: {
        prone: true,
        gyroType: 'heavy_duty',
        componentDamage: { ...DEFAULT_COMPONENT_DAMAGE, gyroHits: 2 },
      },
      capability: walk4,
      botPlayer: new BotPlayer(fixedBotRandom(0.8)),
      d6Roller: () => 6,
    });
    expect(heavyDuty.events.map((event) => event.type)).toEqual([
      GameEventType.PSRTriggered,
      GameEventType.PSRResolved,
      GameEventType.UnitStood,
      GameEventType.MovementDeclared,
    ]);
    expect(heavyDuty.next.units['player-1'].prone).toBe(false);

    // Destroyed leg + both arms destroyed on BipedMek: impossible to stand.
    const limbsDice = countingD6Roller(6);
    const destroyedLimbs = runSingleTurn({
      unitOverrides: {
        prone: true,
        destroyedLocations: ['left_leg', 'left_arm', 'right_arm'],
      },
      capability: walk4,
      botPlayer: new BotPlayer(fixedBotRandom(0.8)),
      d6Roller: limbsDice.roller,
    });
    expect(limbsDice.calls()).toBe(0);
    expect(destroyedLimbs.events).toEqual([]);
    expect(destroyedLimbs.next.units['player-1'].prone).toBe(true);

    // Control: destroyed leg with one intact arm can still attempt stand.
    const oneArmControl = runSingleTurn({
      unitOverrides: {
        prone: true,
        destroyedLocations: ['left_leg', 'left_arm'],
      },
      capability: walk4,
      botPlayer: new BotPlayer(fixedBotRandom(0.8)),
      d6Roller: () => 6,
    });
    expect(oneArmControl.events.map((event) => event.type)).toEqual([
      GameEventType.PSRTriggered,
      GameEventType.PSRResolved,
      GameEventType.UnitStood,
      GameEventType.MovementDeclared,
    ]);
  });

  it('blocks phantom stand-up attempts for non-Mek units/capabilities', () => {
    const vehicleCap: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      movementMode: 'tracked',
      movementHeatProfile: 'none',
    };
    const dice = countingD6Roller(6);

    const run = runSingleTurn({
      unitOverrides: { prone: true, unitType: UnitType.VEHICLE },
      capability: vehicleCap,
      botPlayer: new BotPlayer(fixedBotRandom(0.8)),
      d6Roller: dice.roller,
    });
    expect(dice.calls()).toBe(0);
    expect(run.events).toEqual([]);
    expect(run.next.units['player-1'].prone).toBe(true);
  });

  it('prices hull-down exit once via validateMovement reservedCost without double-charging', () => {
    const walk3: IMovementCapability = { walkMP: 3, runMP: 5, jumpMP: 0 };

    const accepted = runSingleTurn({
      unitOverrides: { hullDown: true, prone: false },
      capability: walk3,
      botPlayer: new ScriptedMovePlayer(
        'player-1',
        SE1,
        MovementType.Walk,
        Facing.Southeast,
      ),
    });
    const declared = accepted.events.find(
      (event) => event.type === GameEventType.MovementDeclared,
    );
    expect(declared?.payload as IMovementDeclaredPayload).toMatchObject({
      mpUsed: 3,
      facing: Facing.Southeast,
    });

    const rejected = runSingleTurn({
      unitOverrides: { hullDown: true, prone: false },
      capability: walk3,
      botPlayer: new ScriptedMovePlayer(
        'player-1',
        S2,
        MovementType.Walk,
        Facing.South,
      ),
    });
    expect(rejected.events).toHaveLength(1);
    expect(rejected.events[0].type).toBe(GameEventType.MovementInvalid);
    expect(rejected.events[0].payload as IMovementInvalidPayload).toMatchObject(
      {
        reason: 'InsufficientMP',
        mpCost: 4,
      },
    );
  });

  it('preserves deterministic seeded execution on prone Walk-2/Run-3 stand-up turns', () => {
    const walk2Run3: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };
    const execute = (seed: number) => {
      const random = new SeededRandom(seed);
      const d6Roller = () => Math.floor(random.next() * 6) + 1;
      return runSingleTurn({
        unitOverrides: { prone: true },
        capability: walk2Run3,
        botPlayer: new BotPlayer(random),
        d6Roller,
      });
    };

    // Pick a seed where BotPlayer rolls Walk on Walk-2/Run-3 (0 remaining MP -> null moveEvent).
    const walkSeed = (() => {
      for (let seed = 1; seed <= 100; seed += 1) {
        if (new SeededRandom(seed).next() >= 0.6) return seed;
      }
      throw new Error('Could not find Walk seed');
    })();

    const runA = execute(walkSeed);
    const runB = execute(walkSeed);
    expect(normalizeEvents(runA.events)).toEqual(normalizeEvents(runB.events));
    expect(runA.next).toEqual(runB.next);
    expect(
      runA.events.some((event) => event.type === GameEventType.PSRTriggered),
    ).toBe(true);
  });
});
