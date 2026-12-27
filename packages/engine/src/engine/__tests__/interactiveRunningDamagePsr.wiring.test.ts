/**
 * Interactive running-with-damage PSR wiring (C-1a). Every interactive
 * movement commit path applies the shared running-with-damage planner once,
 * between MovementDeclared and MovementLocked, and the standalone runner
 * queues the same roll; the end of the phase resolves it.
 *
 * MegaMek 48fcb2f64: `MovePathHandler.java` L1282-L1286, `TWRulesPSR.java`
 * L62-L77.
 */

import { describe, expect, it } from '@jest/globals';

import type { IWeapon } from '@/simulation/ai/types';

import { withUnitState } from '@/__tests__/helpers/sessionState';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { commitValidatedMovement } from '@/simulation/runner/phases/movementCommit';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  PSRTrigger,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IPSRTriggeredPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  resolvePendingPSRs,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { createDiceRoll } from '@/utils/gameplay/hitLocation';

import { runMovementPhase } from '../GameEngine.phases';
import { applyInteractiveSessionMovement } from '../InteractiveSession.actions';
import { runInteractiveSessionAITurn } from '../InteractiveSession.ai';
import { newEvents as appended } from './attackSessionFixtures';
import {
  HIP_AND_GYRO,
  withDamage,
  makeGrid,
  makeUnit,
  psrTuples,
  type IDamageSpec,
} from './interactiveRunningDamagePsr.test-helpers';

const ORIGIN = { q: 0, r: 0 };
const NEXT = { q: 1, r: 0 };
const FAR = { q: 2, r: 0 };
const WATER_1 = JSON.stringify([{ type: TerrainType.Water, level: 1 }]);
const NO_DAMAGE: IDamageSpec = {};
const HIP: IDamageSpec = { hip: true };
const GYRO: IDamageSpec = { gyroHits: 1 };

/** m1 stands at the origin facing Southeast with the given damage. */
function sessionAtMovement(
  damage: IDamageSpec,
  m1: Partial<IGameUnit> = {},
): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    } as never,
    [
      { ...makeUnit('m1', GameSide.Player), ...m1 },
      makeUnit('blocker', GameSide.Opponent),
    ],
  );
  session = startGame(session, GameSide.Player);
  session = advancePhase(session);
  session = withDamage(session, 'm1', damage);
  session = withUnitState(session, 'm1', {
    ...session.currentState.units.m1,
    position: ORIGIN,
    facing: Facing.Southeast,
    heat: 0,
  });
  session = withUnitState(session, 'blocker', {
    ...session.currentState.units.blocker,
    position: { q: -4, r: 4 },
    facing: Facing.North,
  });
  return session;
}

function capability(): Map<string, IMovementCapability> {
  return new Map([['m1', { walkMP: 6, runMP: 9, jumpMP: 0 }]]);
}

const boxcars = () => createDiceRoll(6, 6);
const snakeEyes = () => createDiceRoll(1, 1);

function move(
  session: IGameSession,
  grid: IHexGrid,
  to: IHexCoordinate,
  movementType: MovementType,
): IGameSession {
  const path: IHexCoordinate[] = [];
  for (let q = ORIGIN.q; q <= to.q; q++) path.push({ q, r: 0 });
  return applyInteractiveSessionMovement({
    session,
    grid,
    movementByUnit: capability(),
    unitId: 'm1',
    to,
    facing: Facing.Southeast,
    movementType,
    path,
    // Every check on the way passes.
    diceRoller: diceRollerFromD6(() => 6),
  });
}

describe('interactive running-with-damage PSR wiring', () => {
  it('R-1 a session run with a damaged hip queues one PSR between declare and lock, resolved at End', () => {
    const session = sessionAtMovement(HIP);
    const moved = move(session, makeGrid(), FAR, MovementType.Run);
    const events = appended(session, moved);

    expect(events.map((event) => event.type)).toEqual([
      GameEventType.MovementDeclared,
      GameEventType.PSRTriggered,
      GameEventType.MovementLocked,
    ]);
    expect(events[1].phase).toBe(GamePhase.Movement);
    expect(events[1].payload as IPSRTriggeredPayload).toMatchObject({
      unitId: 'm1',
      reasonCode: PSRTrigger.RunningDamagedHip,
      additionalModifier: 0,
      triggerSource: 'movement-step:1',
      basePilotingSkill: 5,
    });
    expect(moved.currentState.units.m1.pendingPSRs).toHaveLength(1);

    const passed = appended(moved, resolvePendingPSRs(moved, boxcars));
    expect(
      passed.find((event) => event.type === GameEventType.PSRResolved)?.payload,
    ).toMatchObject({ reasonCode: PSRTrigger.RunningDamagedHip, passed: true });
    expect(passed.some((event) => event.type === GameEventType.UnitFell)).toBe(
      false,
    );

    const failed = appended(moved, resolvePendingPSRs(moved, snakeEyes));
    expect(failed.some((event) => event.type === GameEventType.UnitFell)).toBe(
      true,
    );
  });

  it('R-2 a walk, an undamaged run and a hip plus gyro run queue the right number of PSRs', () => {
    const grid = makeGrid();
    const walked = move(
      sessionAtMovement(HIP_AND_GYRO),
      grid,
      FAR,
      MovementType.Walk,
    );
    expect(psrTuples(walked.events)).toEqual([]);

    const clean = move(
      sessionAtMovement(NO_DAMAGE),
      grid,
      FAR,
      MovementType.Run,
    );
    expect(psrTuples(clean.events)).toEqual([]);

    const both = sessionAtMovement(HIP_AND_GYRO);
    const bothMoved = move(both, grid, FAR, MovementType.Run);
    expect(psrTuples(appended(both, bothMoved))).toEqual([
      [PSRTrigger.RunningDamagedGyro, 0, 'movement-step:1'],
    ]);
  });

  it('R-3 interactive and runner commits queue the same PSRs for the same move', () => {
    const cases: Readonly<
      Record<string, { damage: IDamageSpec; terrain: string }>
    > = {
      hip: { damage: HIP, terrain: TerrainType.Clear },
      gyro: { damage: GYRO, terrain: TerrainType.Clear },
      'hip and gyro': { damage: HIP_AND_GYRO, terrain: TerrainType.Clear },
      'gyro into water': { damage: GYRO, terrain: WATER_1 },
      'undamaged into water': { damage: NO_DAMAGE, terrain: WATER_1 },
    };
    for (const [label, { damage, terrain }] of Object.entries(cases)) {
      const session = sessionAtMovement(damage);
      const grid = makeGrid({ '1,0': terrain });
      const movementByUnit = capability();
      const moved = move(session, grid, NEXT, MovementType.Run);
      const interactive = psrTuples(appended(session, moved));
      const declared = appended(session, moved).find(
        (event) => event.type === GameEventType.MovementDeclared,
      );

      const runnerEvents: IGameEvent[] = [];
      commitValidatedMovement({
        currentState: session.currentState,
        events: runnerEvents,
        gameId: session.id,
        grid,
        unitId: 'm1',
        unit: session.currentState.units.m1,
        payload: {
          unitId: 'm1',
          from: ORIGIN,
          to: NEXT,
          facing: Facing.Southeast,
          movementType: MovementType.Run,
          mpUsed: 0,
          heatGenerated: 0,
        },
        validationCapability: movementByUnit.get('m1')!,
        mpCost: (declared!.payload as { mpUsed: number }).mpUsed,
        heatGenerated: 0,
        d6Roller: () => 6,
      });

      expect({ label, psrs: interactive }).toEqual({
        label,
        psrs: psrTuples(runnerEvents),
      });
      expect({ label, any: interactive.length > 0 }).toEqual({
        label,
        any: true,
      });
    }
  });

  it('R-4 the terrain roll on the way comes before the damage roll after the move, as in MegaMek', () => {
    const session = sessionAtMovement(GYRO);
    const moved = move(
      session,
      makeGrid({ '1,0': WATER_1 }),
      NEXT,
      MovementType.Run,
    );

    expect(psrTuples(appended(session, moved))).toEqual([
      [PSRTrigger.EnteringWater, -1, 'movement-step:0'],
      [PSRTrigger.RunningDamagedGyro, 0, 'movement-step:0'],
    ]);
  });

  it('R-8 a heavy-duty gyro from the unit config ignores its first hit', () => {
    const grid = makeGrid();
    const oneHit = sessionAtMovement(GYRO, { gyroType: 'Heavy-Duty' });
    expect(
      psrTuples(appended(oneHit, move(oneHit, grid, FAR, MovementType.Run))),
    ).toEqual([]);

    const twoHits = sessionAtMovement(
      { gyroHits: 2 },
      { gyroType: 'Heavy-Duty' },
    );
    expect(
      psrTuples(appended(twoHits, move(twoHits, grid, FAR, MovementType.Run))),
    ).toEqual([[PSRTrigger.RunningDamagedGyro, 0, 'movement-step:1']]);
  });
});

describe('running-with-damage PSRs on the AI, engine and P2P paths', () => {
  const OPPONENT_ID = 'opponent-1';
  const PLAYER_ID = 'player-1';

  function aiSession(damage: IDamageSpec): IGameSession {
    let session = createGameSession(
      {
        mapRadius: 6,
        turnLimit: 30,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [
        makeUnit(PLAYER_ID, GameSide.Player),
        makeUnit(OPPONENT_ID, GameSide.Opponent),
      ],
    );
    session = startGame(session, GameSide.Player);
    session = rollInitiative(session, GameSide.Opponent, () => 6);
    session = advancePhase(session);
    return withDamage(session, OPPONENT_ID, damage);
  }

  function stubBot(
    unitId: string,
    to: IHexCoordinate,
    from: IHexCoordinate,
    facing: Facing,
  ): BotPlayer {
    const bot = new BotPlayer(new SeededRandom(1));
    const run = { unitId, from, to, facing };
    bot.evaluateRetreat = () => null;
    bot.playMovementPhase = (aiUnit) =>
      aiUnit.unitId === unitId
        ? {
            type: GameEventType.MovementDeclared,
            payload: {
              ...run,
              movementType: MovementType.Run,
              mpUsed: 1,
              heatGenerated: 2,
            },
          }
        : null;
    return bot;
  }

  function oneHexAhead(session: IGameSession, unitId: string) {
    const unit = session.currentState.units[unitId];
    return {
      from: unit.position,
      to: { q: unit.position.q, r: unit.position.r + 1 },
      facing: unit.facing,
      grid: makeGrid(),
    };
  }

  function unitEvents(events: readonly IGameEvent[], unitId: string) {
    return events
      .filter(
        (event) => (event.payload as { unitId?: string }).unitId === unitId,
      )
      .map((event) => event.type);
  }

  it('R-5 the interactive AI turn queues the running-with-damage PSR for its run', () => {
    let session = aiSession(GYRO);
    const before = session;
    const { from, to, facing, grid } = oneHexAhead(session, OPPONENT_ID);
    runInteractiveSessionAITurn(
      {
        side: GameSide.Opponent,
        getSession: () => session,
        setSession: (next) => {
          session = next;
        },
        appendAndPersistEvent: (event) => {
          session = appendEvent(session, event);
        },
        weaponsByUnit: new Map(),
        movementByUnit: new Map([
          [OPPONENT_ID, { walkMP: 6, runMP: 9, jumpMP: 0 }],
        ]),
        gunneryByUnit: new Map(),
        pilotingByUnit: new Map(),
        tonnageByUnit: new Map(),
        grid,
        botPlayer: stubBot(OPPONENT_ID, to, from, facing),
      },
      OPPONENT_ID,
    );

    expect(unitEvents(appended(before, session), OPPONENT_ID)).toEqual([
      GameEventType.MovementDeclared,
      GameEventType.PSRTriggered,
      GameEventType.MovementLocked,
    ]);
    expect(psrTuples(appended(before, session))).toEqual([
      [PSRTrigger.RunningDamagedGyro, 0, 'movement-step:0'],
    ]);
  });

  it('R-6 GameEngine movement (runToCompletion) queues the running-with-damage PSR for a bot run', () => {
    const session = aiSession(HIP);
    const { from, to, facing, grid } = oneHexAhead(session, OPPONENT_ID);
    const moved = runMovementPhase(
      session,
      grid,
      stubBot(OPPONENT_ID, to, from, facing),
      new Map<string, readonly IWeapon[]>(),
      new Map([
        [OPPONENT_ID, { walkMP: 6, runMP: 9, jumpMP: 0 }],
        [PLAYER_ID, { walkMP: 6, runMP: 9, jumpMP: 0 }],
      ]),
      new Map(),
    );

    expect(unitEvents(appended(session, moved), OPPONENT_ID)).toEqual([
      GameEventType.MovementDeclared,
      GameEventType.PSRTriggered,
      GameEventType.MovementLocked,
    ]);
    expect(psrTuples(appended(session, moved))).toEqual([
      [PSRTrigger.RunningDamagedHip, 0, 'movement-step:0'],
    ]);
  });
});
