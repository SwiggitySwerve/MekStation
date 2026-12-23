/**
 * Turn-limit outcome parity (gap #6 / SA1, owner default Q31).
 *
 * MegaMek 48fcb2f64 ends a game whose turn limit expires in a draw unless
 * the scenario scores victory points (VictoryHelper.java:122-127, :243-246).
 * MekStation keeps no victory point tally, so every path that decides a
 * turn-limit result must report a draw while both sides stand, whatever
 * the damage dealt or surviving-unit counts.
 */

import { describe, expect, it } from '@jest/globals';

import type { IQuickGameInstance } from '@/types/quickgame/QuickGameInterfaces';

import { deriveQuickGameResults } from '@/components/quickgame/quickGameResults.derived';
import { GameEngine } from '@/engine/GameEngine';
import { finalizeSessionOutcome } from '@/engine/InteractiveSession.outcome';
import { deriveReplayState } from '@/hooks/replay/useSharedReplayPlayer.helpers';
import {
  calculateGameOutcome,
  determineWinner as determineCalculatorWinner,
} from '@/services/game-resolution/GameOutcomeCalculator';
import { determineWinner as determineRunnerWinner } from '@/simulation/runner/SimulationRunnerState';
import { appendRunnerGameEndedEvent } from '@/simulation/runner/SimulationRunnerTerminalEvent';
import {
  GameEventType,
  GameSide,
  type IGameConfig,
  type IGameEndedPayload,
  type IGameEvent,
  type IGameSession,
  type IGameState,
  type IGameUnit,
} from '@/types/gameplay';
import { createDamageAppliedEvent } from '@/utils/gameplay/gameEvents/combatDamage';
import {
  appendEvent,
  createGameSession,
  endGame,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { replayToSequence } from '@/utils/gameplay/gameSessionReplay';
import {
  checkVictoryConditions,
  deriveState,
} from '@/utils/gameplay/gameState';
import { derivePostBattleReport } from '@/utils/gameplay/postBattleReport';

const TURN_LIMIT = 1;

const config: IGameConfig = {
  mapRadius: 5,
  turnLimit: TURN_LIMIT,
  victoryConditions: ['elimination'],
  optionalRules: [],
};

function unit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: 'test-mech',
    pilotRef: `pilot-${id}`,
    gunnery: 4,
    piloting: 5,
  };
}

function damage(session: IGameSession, unitId: string, amount: number) {
  return appendEvent(
    session,
    createDamageAppliedEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: session.currentState.turn,
      unitId,
      location: 'center_torso',
      damage: amount,
      armorRemaining: 10,
      structureRemaining: 10,
      locationDestroyed: false,
    }),
  );
}

/**
 * Two player units against one opponent at the turn limit. The player has
 * dealt 30 damage and taken 2, so both retired rules would name the player
 * the winner: damage dealt (30 vs 2, far beyond 5%) and survivors (2 vs 1).
 */
function lopsidedSessionAtTurnLimit(): IGameSession {
  let session = startGame(
    createGameSession(config, [
      unit('p1', GameSide.Player),
      unit('p2', GameSide.Player),
      unit('o1', GameSide.Opponent),
    ]),
    GameSide.Player,
  );
  session = damage(session, 'o1', 30);
  session = damage(session, 'p1', 2);
  return session;
}

function gameEndedPayload(session: IGameSession): IGameEndedPayload {
  const ended = session.events.find(
    (event) => event.type === GameEventType.GameEnded,
  );
  if (!ended) throw new Error('expected a GameEnded event');
  return ended.payload as IGameEndedPayload;
}

function outcomeOf(session: IGameSession) {
  return calculateGameOutcome({
    state: session.currentState,
    events: session.events,
    config,
    startedAt: session.createdAt,
    endedAt: session.createdAt,
  });
}

describe('turn limit with both sides standing and no victory points', () => {
  it('sets up a state both retired rules would award to the player', () => {
    const session = lopsidedSessionAtTurnLimit();
    const outcome = outcomeOf(session);

    expect(session.currentState.turn).toBeGreaterThanOrEqual(TURN_LIMIT);
    expect(outcome.playerDamageDealt).toBe(30);
    expect(outcome.opponentDamageDealt).toBe(2);
    expect(outcome.playerUnitsSurviving).toBe(2);
    expect(outcome.opponentUnitsSurviving).toBe(1);
  });

  it('is a draw in the shared outcome calculator', () => {
    const outcome = outcomeOf(lopsidedSessionAtTurnLimit());

    expect(outcome.winner).toBe('draw');
    expect(outcome.reason).toBe('turn_limit');
    expect(outcome.description).not.toMatch(/damage/i);
  });

  it('is a draw in quick-game results', () => {
    const session = lopsidedSessionAtTurnLimit();
    const game = {
      startedAt: session.createdAt,
      endedAt: session.createdAt,
      playerForce: { units: [] },
      opponentForce: { units: [] },
    } as unknown as IQuickGameInstance;

    const { outcome } = deriveQuickGameResults(session, game);

    expect(outcome?.winner).toBe('draw');
    expect(outcome?.reason).toBe('turn_limit');
  });

  it('records a draw when interactive play finalizes the session', () => {
    const { session } = finalizeSessionOutcome({
      session: lopsidedSessionAtTurnLimit(),
      gameConfig: config,
      startedAt: '2026-12-09T00:00:00.000Z',
      linkage: {},
    });

    expect(gameEndedPayload(session)).toMatchObject({
      winner: 'draw',
      reason: 'turn_limit',
    });
    expect(session.currentState.result).toMatchObject({
      winner: 'draw',
      reason: 'turn_limit',
    });
  });

  it('records a draw when auto-resolve ends the session', () => {
    const engine = new GameEngine({ seed: 1, turnLimit: TURN_LIMIT });
    const session = (
      engine as unknown as {
        endSessionFromOutcome(
          session: IGameSession,
          gameConfig: IGameConfig,
        ): IGameSession;
      }
    ).endSessionFromOutcome(lopsidedSessionAtTurnLimit(), config);

    expect(gameEndedPayload(session)).toMatchObject({
      winner: 'draw',
      reason: 'turn_limit',
    });
  });

  it('records a draw in the simulation runner GameEnded event', () => {
    const state = lopsidedSessionAtTurnLimit().currentState;
    const events: IGameEvent[] = [];

    appendRunnerGameEndedEvent({
      events,
      gameId: state.gameId,
      state,
      turnLimit: TURN_LIMIT,
      winner: determineRunnerWinner(state, TURN_LIMIT),
      haltedByCriticalAnomaly: false,
    });

    expect(events[0]?.payload).toMatchObject({
      winner: 'draw',
      reason: 'turn_limit',
    });
  });

  it('is a draw in the winner helpers', () => {
    const state = lopsidedSessionAtTurnLimit().currentState;
    const pastLimit: IGameState = { ...state, turn: TURN_LIMIT + 1 };
    const engine = new GameEngine({ seed: 1, turnLimit: TURN_LIMIT });
    const engineWinner = (
      engine as unknown as {
        determineWinnerFromState(state: IGameState): GameSide | 'draw';
      }
    ).determineWinnerFromState(state);

    expect(determineCalculatorWinner(state, config)).toBe('draw');
    expect(engineWinner).toBe('draw');
    expect(checkVictoryConditions(pastLimit, config)).toBe('draw');
  });
});

describe('results the turn-limit rule does not change', () => {
  it('a side eliminated before the limit still wins by elimination', () => {
    const early = startGame(
      createGameSession({ ...config, turnLimit: 10 }, [
        unit('p1', GameSide.Player),
        unit('o1', GameSide.Opponent),
      ]),
      GameSide.Player,
    );
    const state: IGameState = {
      ...early.currentState,
      units: {
        ...early.currentState.units,
        o1: { ...early.currentState.units.o1, destroyed: true },
      },
    };
    const outcome = calculateGameOutcome({
      state,
      events: early.events,
      config: { ...config, turnLimit: 10 },
      startedAt: early.createdAt,
      endedAt: early.createdAt,
    });

    expect(state.turn).toBeLessThan(10);
    expect(outcome).toMatchObject({ winner: 'player', reason: 'elimination' });
  });

  it('a side eliminated on the final turn loses: the survivor wins, not a draw (D-turnlimit a)', () => {
    const atLimit = lopsidedSessionAtTurnLimit();
    const engine = new GameEngine({ seed: 1, turnLimit: TURN_LIMIT });
    const engineWinner = (state: IGameState) =>
      (
        engine as unknown as {
          determineWinnerFromState(state: IGameState): GameSide | 'draw';
        }
      ).determineWinnerFromState(state);
    const destroy = (ids: readonly string[]): IGameState => {
      const units = { ...atLimit.currentState.units };
      for (const id of ids) units[id] = { ...units[id], destroyed: true };
      return { ...atLimit.currentState, units };
    };
    const cases = [
      { destroyed: ['o1'], winner: 'player', side: GameSide.Player },
      { destroyed: ['p1', 'p2'], winner: 'opponent', side: GameSide.Opponent },
    ] as const;

    expect(atLimit.currentState.turn).toBe(TURN_LIMIT);
    for (const { destroyed, winner, side } of cases) {
      const state = destroy(destroyed);
      const outcome = calculateGameOutcome({
        state,
        events: atLimit.events,
        config,
        startedAt: atLimit.createdAt,
        endedAt: atLimit.createdAt,
      });

      expect(outcome).toMatchObject({ winner, reason: 'elimination' });
      expect(determineCalculatorWinner(state, config)).toBe(winner);
      expect(engineWinner(state)).toBe(side);
      // The reducer applies the limit once the final turn has ended.
      expect(
        checkVictoryConditions({ ...state, turn: TURN_LIMIT + 1 }, config),
      ).toBe(side);
    }
  });

  it('a session already recorded with a turn-limit winner keeps that winner', () => {
    const recorded = endGame(
      lopsidedSessionAtTurnLimit(),
      GameSide.Player,
      'turn_limit',
    );

    expect(outcomeOf(recorded)).toMatchObject({
      winner: 'player',
      reason: 'turn_limit',
    });
  });

  it('a stored pre-change log folds to its recorded damage-rule winner on every reader', () => {
    // A log written before this rule: the damage tie-break named the player
    // the turn-limit winner. Stored logs are JSON, so round-trip the events
    // and rebuild state only by folding them.
    const live = lopsidedSessionAtTurnLimit();
    const recordedEnd: IGameEvent = {
      id: 'pre-change-game-ended',
      gameId: live.id,
      sequence: live.events.length,
      timestamp: live.updatedAt,
      type: GameEventType.GameEnded,
      turn: live.currentState.turn,
      phase: live.currentState.phase,
      payload: {
        winner: GameSide.Player,
        reason: 'turn_limit',
        turns: live.currentState.turn,
      } satisfies IGameEndedPayload,
    };
    const storedEvents = JSON.parse(
      JSON.stringify([...live.events, recordedEnd]),
    ) as IGameEvent[];
    const folded: IGameSession = {
      ...live,
      events: storedEvents,
      currentState: deriveState(live.id, storedEvents),
    };
    const lastIndex = storedEvents.length - 1;

    expect(folded.currentState.result).toMatchObject({
      winner: GameSide.Player,
      reason: 'turn_limit',
    });
    expect(outcomeOf(folded)).toMatchObject({
      winner: 'player',
      reason: 'turn_limit',
    });
    expect(derivePostBattleReport(folded)).toMatchObject({
      winner: GameSide.Player,
      reason: 'turn_limit',
    });
    expect(
      deriveReplayState(live.id, storedEvents, lastIndex).result,
    ).toMatchObject({ winner: GameSide.Player, reason: 'turn_limit' });
    expect(
      replayToSequence(folded, storedEvents[lastIndex].sequence).result,
    ).toMatchObject({ winner: GameSide.Player, reason: 'turn_limit' });
  });
});
