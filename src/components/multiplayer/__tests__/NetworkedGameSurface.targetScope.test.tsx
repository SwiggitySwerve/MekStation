/**
 * Sequenced hosted play: a weapon target belongs to one activation.
 *
 * The surface owns the target choice so ordinary rerenders keep it, but
 * the server decides who acts. When the server's broadcast moves the
 * activation to another actor, phase, turn or match, the next shooter
 * must choose again instead of inheriting a live "Declare" button.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 */
import '@testing-library/jest-dom';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';

import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import {
  GamePhase,
  GameSide,
  LockState,
} from '@/types/gameplay/GameSessionInterfaces';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import {
  chooseFirstMover,
  rollInitiative,
} from '@/utils/gameplay/turnSequence';

import { NetworkedGameSurface } from '../NetworkedGameSurface';
import {
  sequencedActivationKey,
  useActivationTarget,
} from '../NetworkedGameSurface.targetScope';

const SEATS: readonly IMatchSeat[] = [
  {
    slotId: 'alpha-1',
    side: 'Alpha',
    seatNumber: 1,
    occupant: { playerId: 'pid_host', displayName: 'Host' },
    kind: 'human',
    ready: true,
  },
  {
    slotId: 'bravo-1',
    side: 'Bravo',
    seatNumber: 1,
    occupant: { playerId: 'pid_guest', displayName: 'Guest' },
    kind: 'human',
    ready: true,
  },
];

function pilot(id: string, name: string, side: GameSide, unitRef: string) {
  return {
    id,
    name,
    side,
    unitRef,
    pilotRef: `pilot-${id}`,
    gunnery: 4,
    piloting: 5,
  };
}

function sequencedMovement(id = 'target-scope-fixture'): IGameSession {
  const session = startGame(
    createGameSession(
      {
        mapRadius: 6,
        turnLimit: 0,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [
        pilot('player-1', 'Atlas', GameSide.Player, 'atlas-as7-d'),
        pilot('player-2', 'Hunchback', GameSide.Player, 'hunchback-hbk-4g'),
        pilot('opponent-1', 'Marauder', GameSide.Opponent, 'marauder-mad-3r'),
      ],
      { sequencedTurns: true, id, createdAt: '2026-05-19T00:00:00.000Z' },
    ),
    GameSide.Player,
  );
  const dice = [6, 6, 1, 1];
  const rolled = rollInitiative(session, undefined, () => dice.shift()!);
  return advancePhase(
    chooseFirstMover(rolled, GameSide.Player, GameSide.Player),
  );
}

/**
 * The server's view of a weapon-attack activation: `active` is the only
 * pending unit, so `getActivePhaseUnitId` names it.
 */
function weaponActivation(
  active: string,
  { turn, matchId }: { turn?: number; matchId?: string } = {},
): IGameSession {
  const base = sequencedMovement(matchId);
  const units = Object.fromEntries(
    Object.entries(base.currentState.units).map(([unitId, unit]) => [
      unitId,
      {
        ...unit,
        lockState: unitId === active ? LockState.Pending : LockState.Locked,
      },
    ]),
  );
  return {
    ...base,
    currentState: {
      ...base.currentState,
      phase: GamePhase.WeaponAttack,
      turn: turn ?? base.currentState.turn,
      units,
    },
  };
}

function surface(session: IGameSession) {
  return (
    <NetworkedGameSurface
      mirrorSession={session}
      mirrorEvents={session.events}
      seats={SEATS}
      playerId="pid_host"
      hostPlayerId="pid_host"
      status="ready"
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={jest.fn(() => true)}
    />
  );
}

function chooseMarauder() {
  fireEvent.change(screen.getByRole('combobox', { name: 'Target' }), {
    target: { value: 'opponent-1' },
  });
  expect(screen.getByTestId('declare-attack-button')).toBeInTheDocument();
}

function expectNoInheritedTarget() {
  expect(screen.getByRole('combobox', { name: 'Target' })).toHaveValue('');
  expect(screen.queryByTestId('declare-attack-button')).toBeNull();
}

describe('NetworkedGameSurface — sequenced target scope', () => {
  it('keeps the chosen target across an ordinary rerender of the same activation', () => {
    const { rerender } = render(surface(weaponActivation('player-1')));
    chooseMarauder();
    // A fresh broadcast object for the same activation is not a new choice.
    rerender(surface(weaponActivation('player-1')));
    expect(screen.getByRole('combobox', { name: 'Target' })).toHaveValue(
      'opponent-1',
    );
    expect(screen.getByTestId('declare-attack-button')).toBeInTheDocument();
  });

  it('does not hand the previous allied attacker’s target to the next shooter', () => {
    const { rerender } = render(surface(weaponActivation('player-1')));
    chooseMarauder();
    rerender(surface(weaponActivation('player-2')));
    expect(screen.getByText('Hunchback')).toBeInTheDocument();
    expectNoInheritedTarget();
  });

  it('does not carry a target into the next turn for the same actor', () => {
    const { rerender } = render(surface(weaponActivation('player-1')));
    chooseMarauder();
    rerender(surface(weaponActivation('player-1', { turn: 2 })));
    expectNoInheritedTarget();
  });

  it('does not carry a target into another match with the same unit ids', () => {
    const { rerender } = render(surface(weaponActivation('player-1')));
    chooseMarauder();
    rerender(
      surface(weaponActivation('player-1', { matchId: 'another-match' })),
    );
    expectNoInheritedTarget();
  });

  it('does not restore a stale target when the server returns to the earlier actor', () => {
    const { rerender } = render(surface(weaponActivation('player-1')));
    chooseMarauder();
    rerender(surface(weaponActivation('player-2')));
    rerender(surface(weaponActivation('player-1', { turn: 2 })));
    expectNoInheritedTarget();
  });
});

function inPhase(session: IGameSession, phase: GamePhase): IGameSession {
  return { ...session, currentState: { ...session.currentState, phase } };
}

/** The Marauder stands next to the Atlas so the Atlas also acts in melee. */
function adjacentDuel(session: IGameSession): IGameSession {
  const { units } = session.currentState;
  const { q, r } = units['player-1'].position;
  return {
    ...session,
    currentState: {
      ...session.currentState,
      units: {
        ...units,
        'opponent-1': { ...units['opponent-1'], position: { q: q + 1, r } },
      },
    },
  };
}

function unsequenced(session: IGameSession): IGameSession {
  return {
    ...session,
    currentState: { ...session.currentState, sequencedTurns: undefined },
  };
}

function hookAt(session: IGameSession) {
  return renderHook(({ s }) => useActivationTarget(s), {
    initialProps: { s: session },
  });
}

describe('useActivationTarget — activation boundaries', () => {
  it('drops the weapon target when the same actor moves to the physical phase', () => {
    const weapon = adjacentDuel(weaponActivation('player-1'));
    const physical = inPhase(weapon, GamePhase.PhysicalAttack);
    // Same match, turn and actor: only the phase differs.
    expect(getActivePhaseUnitId(weapon)).toBe('player-1');
    expect(getActivePhaseUnitId(physical)).toBe('player-1');
    const { result, rerender } = hookAt(weapon);
    act(() => result.current[1]('opponent-1'));
    expect(result.current[0]).toBe('opponent-1');
    rerender({ s: physical });
    expect(result.current[0]).toBeNull();
  });

  it('does not restore a target when the same activation is re-entered', () => {
    // A branch rewind can put the server back on an activation the client
    // already left; the abandoned choice must not reappear.
    const first = weaponActivation('player-1');
    const { result, rerender } = hookAt(first);
    act(() => result.current[1]('opponent-1'));
    rerender({ s: weaponActivation('player-2') });
    expect(result.current[0]).toBeNull();
    rerender({ s: weaponActivation('player-1') });
    expect(result.current[0]).toBeNull();
  });

  it('does not restore a weapon target after a physical detour for the same actor', () => {
    const weapon = adjacentDuel(weaponActivation('player-1'));
    const { result, rerender } = hookAt(weapon);
    act(() => result.current[1]('opponent-1'));
    rerender({ s: inPhase(weapon, GamePhase.PhysicalAttack) });
    rerender({ s: weapon });
    expect(result.current[0]).toBeNull();
  });

  it('scopes a new choice to the new activation', () => {
    const weapon = adjacentDuel(weaponActivation('player-1'));
    const physical = inPhase(weapon, GamePhase.PhysicalAttack);
    const { result, rerender } = hookAt(weapon);
    act(() => result.current[1]('opponent-1'));
    rerender({ s: physical });
    act(() => result.current[1]('opponent-1'));
    expect(result.current[0]).toBe('opponent-1');
    act(() => result.current[1](null));
    expect(result.current[0]).toBeNull();
  });

  it('keeps one unscoped choice in non-sequenced play across phases and actors', () => {
    const weapon = unsequenced(weaponActivation('player-1'));
    expect(sequencedActivationKey(weapon)).toBeNull();
    const { result, rerender } = hookAt(weapon);
    act(() => result.current[1]('opponent-1'));
    rerender({ s: inPhase(weapon, GamePhase.PhysicalAttack) });
    expect(result.current[0]).toBe('opponent-1');
    rerender({ s: unsequenced(weaponActivation('player-2', { turn: 2 })) });
    expect(result.current[0]).toBe('opponent-1');
  });
});
