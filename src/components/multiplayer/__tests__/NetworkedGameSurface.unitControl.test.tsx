/**
 * Co-op mission: each player reads who commands whose units, and orders are
 * offered only for a unit this player commands.
 *
 * @spec openspec/specs/multiplayer-game-surface/spec.md
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import type {
  IGameSession,
  IUnitControlChangedPayload,
} from '@/types/gameplay/GameSessionInterfaces';

import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { TEAMMATE_ACTIVE_REASON } from '@/lib/multiplayer/unitControlNotice';
import { GamePhase, GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { createUnitControlChangedEvent } from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  getActivePhaseUnitId,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import {
  chooseFirstMover,
  rollInitiative,
} from '@/utils/gameplay/turnSequence';

import { NetworkedGameSurface } from '../NetworkedGameSurface';
import { MatchPauseOverlay } from '../NetworkedGameSurface.overlays';

const OWNERS = new Map([
  ['player-1', 'pid_guest'],
  ['player-2', 'pid_guest'],
  ['player-3', 'pid_ally'],
]);

const unit = (id: string, name: string, side: GameSide) => ({
  id,
  name,
  side,
  unitRef: name.toLowerCase(),
  pilotRef: `pilot-${id}`,
  gunnery: 4,
  piloting: 5,
});

/** Movement, with one of the crew's units active. */
function crewBattle(): IGameSession {
  const created = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      unit('player-1', 'Atlas', GameSide.Player),
      unit('player-2', 'Locust', GameSide.Player),
      unit('player-3', 'Awesome', GameSide.Player),
      unit('opponent-1', 'Marauder', GameSide.Opponent),
    ],
    {
      sequencedTurns: true,
      id: 'crew-fixture',
      createdAt: '2026-05-19T00:00:00.000Z',
    },
  );
  const dice = [6, 6, 1, 1];
  const rolled = rollInitiative(
    startGame(created, GameSide.Player),
    undefined,
    () => dice.shift()!,
  );
  return advancePhase(
    chooseFirstMover(rolled, GameSide.Player, GameSide.Player),
  );
}

function control(
  session: IGameSession,
  controllerPlayerId: string,
  reason: IUnitControlChangedPayload['reason'],
  unitIds = ['player-1', 'player-2'],
): IGameSession {
  return unitIds.reduce(
    (next, unitId) =>
      appendEvent(
        next,
        createUnitControlChangedEvent({
          gameId: next.id,
          sequence: next.events.length,
          turn: next.currentState.turn,
          phase: next.currentState.phase,
          unitId,
          ownerPlayerId: OWNERS.get(unitId)!,
          controllerPlayerId,
          reason,
        }),
      ),
    session,
  );
}

function renderFor(playerId: string, session: IGameSession) {
  render(
    <NetworkedGameSurface
      mirrorSession={buildMirrorSession(session.events)}
      mirrorEvents={session.events}
      seats={[]}
      playerId={playerId}
      hostPlayerId="pid_host"
      status="ready"
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={jest.fn(() => true)}
      verifiedLocalSide={GameSide.Player}
      unitOwners={OWNERS}
    />,
  );
}

const notice = () => screen.getByTestId('unit-control-notice');

describe('co-op unit control on the battle screen', () => {
  const battle = crewBattle();
  const taken = control(battle, 'pid_host', 'owner-disconnected');

  it('starts with one of the crew active and nothing to announce', () => {
    expect(battle.currentState.phase).toBe(GamePhase.Movement);
    expect(getActivePhaseUnitId(battle)).toBe('player-1');
    renderFor('pid_guest', battle);
    expect(notice()).toBeEmptyDOMElement();
    expect(screen.queryByText(TEAMMATE_ACTIVE_REASON)).toBeNull();
  });

  it.each([
    [
      'pid_host',
      'A teammate lost connection. You now command Atlas and Locust until they return.',
    ],
    [
      'pid_ally',
      'A player lost connection. The host now commands Atlas and Locust until they return.',
    ],
    [
      'pid_guest',
      'The host commands Atlas and Locust for now. You take over again at the start of the next phase.',
    ],
  ])('tells %s who commands the missing player units', (playerId, sentence) => {
    renderFor(playerId, taken);
    expect(notice()).toHaveTextContent(sentence);
  });

  it('does not call a stand-in teammate the host', () => {
    renderFor(
      'pid_guest',
      control(battle, 'pid_ally', 'owner-disconnected', ['player-2']),
    );
    expect(notice()).toHaveTextContent('A teammate commands Locust for now.');
  });

  it.each([
    ['pid_guest', 'Welcome back. You command Atlas and Locust again.'],
    ['pid_host', 'A player is back and commands Atlas and Locust again.'],
  ])('tells %s when the units go back', (playerId, sentence) => {
    renderFor(playerId, control(taken, 'pid_guest', 'owner-returned'));
    expect(notice()).toHaveTextContent(sentence);
  });

  it.each([
    ['pid_guest', false],
    ['pid_ally', false],
    ['pid_host', true],
  ])(
    'after the takeover %s may order the active unit: %s',
    (playerId, allowed) => {
      renderFor(playerId, taken);
      expect(screen.queryAllByText(TEAMMATE_ACTIVE_REASON).length > 0).toBe(
        !allowed,
      );
    },
  );
});

describe('co-op pause overlay', () => {
  const pause = (graceRemainingMs: number, pendingSlots: string[]) =>
    render(
      <MatchPauseOverlay
        info={{
          reason: 'peer-pending',
          pendingSlots,
          graceRemainingMs,
          pendingExpiresAtMs: null,
        }}
      />,
    );

  it('names a teammate, not a player id, and says what happens next', () => {
    pause(30_000, ['coop:pid_guest']);
    const overlay = screen.getByTestId('match-pause-overlay');
    expect(overlay).toHaveTextContent('Waiting for a teammate to reconnect.');
    expect(overlay).toHaveTextContent(
      'a connected teammate commands their units until they return',
    );
    expect(overlay).not.toHaveTextContent('pid_guest');
    expect(screen.getByTestId('match-pause-countdown')).toHaveTextContent(
      '30s',
    );
  });

  it('shows no countdown once the reconnect time is over', () => {
    pause(0, ['coop:pid_guest', 'coop:pid_ally']);
    expect(screen.getByTestId('match-pause-overlay')).toHaveTextContent(
      'Waiting for 2 teammates to reconnect.',
    );
    expect(screen.queryByTestId('match-pause-countdown')).toBeNull();
  });

  it('keeps versus seats by name without the takeover promise', () => {
    pause(30_000, ['bravo-1']);
    const overlay = screen.getByTestId('match-pause-overlay');
    expect(overlay).toHaveTextContent('Waiting for bravo-1 to reconnect.');
    expect(overlay).not.toHaveTextContent('teammate');
  });
});
