/**
 * Unit tests for the Forced Withdrawal rule, the player withdrawal
 * action, and the withdrawal edge-exit pass.
 */

import { describe, it, expect } from '@jest/globals';

import {
  GameEventType,
  GameSide,
  type IGameConfig,
  type IGameSession,
  type IGameUnit,
} from '@/types/gameplay';
import { createMoraleShiftedEvent } from '@/utils/gameplay/gameEvents';
import { createGameSession, startGame } from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';

import { isSideMoraleBroken } from '../forcedWithdrawal';
import {
  applyForcedWithdrawalCheck,
  declarePlayerWithdrawal,
} from '../withdrawalProcessing';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function gameUnit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: 'atlas-as7-d',
    pilotRef: `pilot-${id}`,
    gunnery: 4,
    piloting: 5,
  };
}

function config(forcedWithdrawal = false): IGameConfig {
  return {
    mapRadius: 5,
    turnLimit: 0,
    victoryConditions: ['elimination'],
    optionalRules: [],
    forcedWithdrawal,
  };
}

const UNITS: IGameUnit[] = [
  gameUnit('player-1', GameSide.Player),
  gameUnit('player-2', GameSide.Player),
  gameUnit('opponent-1', GameSide.Opponent),
];

function newSession(forcedWithdrawal = false): IGameSession {
  let session = createGameSession(config(forcedWithdrawal), UNITS);
  session = startGame(session, GameSide.Player);
  return session;
}

/** Force a side's morale to BROKEN by appending a MoraleShifted event. */
function breakSideMorale(session: IGameSession, side: GameSide): IGameSession {
  return appendEvent(
    session,
    createMoraleShiftedEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: session.currentState.turn,
      phase: session.currentState.phase,
      side,
      from: 'STEADY',
      to: 'BROKEN',
      cause: 'test',
    }),
  );
}

const nearestEdge = () => 'south' as const;

// ---------------------------------------------------------------------------
// Forced-withdrawal predicates
// ---------------------------------------------------------------------------

describe('isSideMoraleBroken', () => {
  it('is true at BROKEN and ROUTED', () => {
    expect(isSideMoraleBroken('BROKEN')).toBe(true);
    expect(isSideMoraleBroken('ROUTED')).toBe(true);
  });

  it('is false at SHAKEN and above', () => {
    expect(isSideMoraleBroken('SHAKEN')).toBe(false);
    expect(isSideMoraleBroken('STEADY')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Forced Withdrawal Rule
// ---------------------------------------------------------------------------

describe('Forced Withdrawal Rule — broken morale', () => {
  it('withdraws every non-withdrawing unit of a broken side', () => {
    let session = newSession(true);
    session = breakSideMorale(session, GameSide.Player);
    session = applyForcedWithdrawalCheck(session, nearestEdge);

    expect(session.currentState.units['player-1'].isWithdrawing).toBe(true);
    expect(session.currentState.units['player-2'].isWithdrawing).toBe(true);
    // The non-broken opponent side is untouched.
    expect(session.currentState.units['opponent-1'].isWithdrawing).toBeFalsy();

    const triggers = session.events.filter(
      (e) => e.type === GameEventType.ForcedWithdrawalTriggered,
    );
    expect(triggers).toHaveLength(2);
    expect(
      triggers.every(
        (e) => (e.payload as { reason: string }).reason === 'morale-broken',
      ),
    ).toBe(true);
  });
});

describe('Forced Withdrawal Rule — disabled', () => {
  it('withdraws nothing and emits no events when the rule is off', () => {
    let session = newSession(false);
    session = breakSideMorale(session, GameSide.Player);
    const before = session.events.length;
    session = applyForcedWithdrawalCheck(session, nearestEdge);

    expect(session.events.length).toBe(before);
    expect(session.currentState.units['player-1'].isWithdrawing).toBeFalsy();
  });
});

describe('Forced Withdrawal Rule — never withdrawn twice', () => {
  it('does not re-trigger a unit already withdrawing', () => {
    let session = newSession(true);
    session = breakSideMorale(session, GameSide.Player);
    session = applyForcedWithdrawalCheck(session, nearestEdge);
    const firstCount = session.events.filter(
      (e) => e.type === GameEventType.ForcedWithdrawalTriggered,
    ).length;

    // A second check with the same broken morale finds the units
    // already withdrawing — no duplicate events.
    session = applyForcedWithdrawalCheck(session, nearestEdge);
    const secondCount = session.events.filter(
      (e) => e.type === GameEventType.ForcedWithdrawalTriggered,
    ).length;
    expect(secondCount).toBe(firstCount);
  });
});

// ---------------------------------------------------------------------------
// Player Withdrawal Declaration
// ---------------------------------------------------------------------------

describe('Player Withdrawal Declaration', () => {
  it('flags the unit and emits a player WithdrawalDeclared event', () => {
    let session = newSession();
    session = declarePlayerWithdrawal(session, 'player-1', 'east');

    const unit = session.currentState.units['player-1'];
    expect(unit.isWithdrawing).toBe(true);
    expect(unit.retreatTargetEdge).toBe('east');

    const declared = session.events.find(
      (e) => e.type === GameEventType.WithdrawalDeclared,
    );
    expect(declared).toBeDefined();
    expect((declared!.payload as { edge: string }).edge).toBe('east');
    expect((declared!.payload as { declaredBy: string }).declaredBy).toBe(
      'player',
    );
  });
});
