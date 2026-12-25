/**
 * Co-op mission: each player reads who commands whose units, and orders are
 * offered only for a unit this player commands.
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { IMatchPausedInfo } from '@/hooks/useMultiplayerSession';
import type {
  IGameSession,
  IUnitControlChangedPayload,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import {
  COMMAND_RETURNS_REASON,
  teammateActiveReason,
} from '@/lib/multiplayer/unitControlNotice';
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

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const TEAMMATE_ACTIVE_REASON = /commands the active unit/;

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
      // Rows two from the middle keep every unit inside a radius 4 board.
      mapRadius: 4,
      deployRow: 2,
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

function renderFor(
  playerId: string,
  session: IGameSession,
  hostPlayerId = 'pid_host',
  away?: string,
  onTakeOver = jest.fn(),
) {
  render(
    <NetworkedGameSurface
      mirrorSession={buildMirrorSession(session.events)}
      mirrorEvents={session.events}
      seats={[]}
      playerId={playerId}
      hostPlayerId={hostPlayerId}
      status={away ? 'paused' : 'ready'}
      pausedInfo={
        away
          ? {
              reason: 'peer-pending',
              pendingSlots: [away],
              graceRemainingMs: 30_000,
              pendingExpiresAtMs: null,
            }
          : null
      }
      onTakeOver={onTakeOver}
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

  it.each([
    ['pid_host', true],
    ['pid_ally', false],
    ['pid_guest', false],
  ])('shows %s the concede control: %s', (playerId, shown) => {
    renderFor(playerId, battle);
    fireEvent.click(screen.getByTestId('compact-menu'));
    fireEvent.click(screen.getByRole('button', { name: 'Match Details' }));
    expect(screen.queryByTestId('concede-button') !== null).toBe(shown);
  });

  it('lets the host take over a missing player at once', () => {
    const onTakeOver = jest.fn();
    renderFor('pid_ally', battle, 'pid_ally', 'coop:pid_guest', onTakeOver);
    fireEvent.click(
      screen.getByRole('button', { name: /^Take Over .*Atlas.*Locust/ }),
    );
    expect(onTakeOver).toHaveBeenCalledWith('coop:pid_guest');
  });

  it.each([
    ['a player who is not the host', 'pid_ally', 'pid_host'],
    ['a host without units', 'pid_host', 'pid_host'],
  ])('offers no take-over to %s', (_who, playerId, hostPlayerId) => {
    renderFor(playerId, battle, hostPlayerId, 'coop:pid_guest');
    expect(screen.queryByRole('button', { name: /^Take Over/ })).toBeNull();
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

  it('tells the owner once that their unit is not theirs yet', () => {
    renderFor('pid_guest', taken);
    expect(notice()).toHaveTextContent('The host commands Atlas and Locust');
    expect(screen.queryByText(TEAMMATE_ACTIVE_REASON)).toBeNull();
    expect(screen.getAllByText(COMMAND_RETURNS_REASON)[0]).toBeInTheDocument();
  });

  it.each([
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

describe('two players on one side of a hosted match', () => {
  const seat = (
    slotId: string,
    side: IMatchSeat['side'],
    player: readonly [id: string, name: string] | null,
  ): IMatchSeat => ({
    slotId,
    side,
    seatNumber: Number(slotId.slice(-1)),
    kind: player ? 'human' : 'ai',
    ready: true,
    occupant: player && { playerId: player[0], displayName: player[1] },
    ...(player ? {} : { aiProfile: 'basic' }),
  });
  // Atlas and Awesome belong to Dana's seat, Locust to Bea's.
  const everyone = [
    seat('alpha-1', 'Alpha', ['pid_dana', 'Dana']),
    seat('alpha-2', 'Alpha', ['pid_bea', 'Bea']),
    seat('bravo-1', 'Bravo', ['pid_cal', 'Cal']),
    seat('bravo-2', 'Bravo', null),
  ];
  let seats = everyone;
  const battle = crewBattle();
  const pausedFor = (...pendingSlots: string[]): IMatchPausedInfo => ({
    reason: 'peer-pending',
    pendingSlots,
    graceRemainingMs: 30_000,
    pendingExpiresAtMs: null,
  });
  const onTakeOver = jest.fn();
  const onMarkSeatAi = jest.fn();
  const onSendGameIntent = jest.fn(() => true);
  beforeEach(() => {
    jest.clearAllMocks();
    seats = everyone;
  });

  function show(
    playerId: string,
    session: IGameSession = battle,
    pausedInfo: IMatchPausedInfo | null = null,
  ) {
    render(
      <NetworkedGameSurface
        fitViewport
        mirrorSession={buildMirrorSession(session.events)}
        mirrorEvents={session.events}
        seats={seats}
        playerId={playerId}
        hostPlayerId="pid_dana"
        status={pausedInfo ? 'paused' : 'ready'}
        pausedInfo={pausedInfo}
        closedInfo={null}
        intentError={null}
        onClearIntentError={jest.fn()}
        onSendGameIntent={onSendGameIntent}
        onTakeOver={onTakeOver}
        onMarkSeatAi={onMarkSeatAi}
      />,
    );
  }

  it('offers orders to the player whose unit is up', () => {
    show('pid_dana');
    expect(screen.queryByText(/commands the active unit/)).toBeNull();
    expect(screen.queryByText('Waiting for Dana')).toBeNull();
  });

  it('names the teammate whose unit is up and offers no orders for it', () => {
    show('pid_bea');
    expect(
      screen
        .getAllByRole('status')
        .filter((each) => each.textContent === teammateActiveReason('Dana')),
    ).toHaveLength(1);
    expect(
      screen.getAllByRole('button', { name: 'Waiting for Dana' })[0],
    ).toBeDisabled();
    expect(screen.queryByRole('button', { name: /pass/i })).toBeNull();
  });

  const openDetails = () => {
    fireEvent.click(screen.getByTestId('compact-menu'));
    fireEvent.click(screen.getByRole('button', { name: 'Match Details' }));
  };

  it("keeps a teammate's active unit out of the details panel", () => {
    show('pid_bea');
    openDetails();
    expect(screen.queryByRole('button', { name: /eject/i })).toBeNull();
  });

  it("opens a teammate's unit to look at and names who commands it", () => {
    show('pid_dana');
    fireEvent.click(screen.getByTestId('unit-token-player-2'));
    const sheet = within(screen.getByTestId('record-sheet-panel'));
    expect(sheet.getByText('Bea commands this unit.')).toBeVisible();
    fireEvent.click(screen.getByTestId('unit-token-player-1'));
    expect(screen.queryByText(/commands this unit/)).toBeNull();
    expect(onSendGameIntent).not.toHaveBeenCalled();
  });

  it("does not show an opponent's turn as a teammate's", () => {
    show('pid_cal');
    expect(screen.queryByText(/commands the active unit/)).toBeNull();
  });

  it('names both players when one stands in for the other', () => {
    const taken = appendEvent(
      battle,
      createUnitControlChangedEvent({
        gameId: battle.id,
        sequence: battle.events.length,
        turn: battle.currentState.turn,
        phase: battle.currentState.phase,
        unitId: 'player-2',
        ownerPlayerId: 'pid_bea',
        controllerPlayerId: 'pid_dana',
        reason: 'owner-disconnected',
      }),
    );
    show('pid_cal', taken);
    expect(notice()).toHaveTextContent(
      'Bea lost connection. Dana now commands Locust until they return.',
    );
  });

  it('does not let one player concede while a teammate still fights', () => {
    show('pid_dana');
    openDetails();
    expect(screen.getByTestId('concede-button')).toBeDisabled();
    expect(
      screen.getByText(
        'A teammate still fights. One player cannot concede for the whole side.',
      ),
    ).toBeVisible();
  });

  describe('while a player is away', () => {
    const overlay = () => within(screen.getByTestId('match-pause-overlay'));

    it('lets the host take over a teammate', () => {
      show('pid_dana', battle, pausedFor('alpha-2'));
      expect(screen.getByTestId('match-pause-overlay')).toHaveTextContent(
        'Waiting for Bea to reconnect.',
      );
      expect(screen.getByTestId('match-pause-overlay')).toHaveTextContent(
        'a teammate commands their unit until they return',
      );
      fireEvent.click(
        overlay().getByRole('button', { name: 'Take Over For Bea' }),
      );
      expect(onTakeOver).toHaveBeenCalledWith('alpha-2');
      expect(
        overlay().getByRole('button', {
          name: 'Let The Computer Play For Bea',
        }),
      ).toBeEnabled();
    });

    it('offers the host only the computer for the other side', () => {
      show('pid_dana', battle, pausedFor('bravo-1'));
      expect(overlay().queryByRole('button', { name: /Take Over/ })).toBeNull();
      expect(
        overlay().getByRole('button', {
          name: 'Let The Computer Play For Cal',
        }),
      ).toBeEnabled();
      expect(screen.getByTestId('match-pause-overlay')).toHaveTextContent(
        'their side loses the battle',
      );
    });

    it('names a player on two sides once and takes over on the shared one', () => {
      seats = [
        seat('alpha-1', 'Alpha', ['pid_cal', 'Cal']),
        seat('alpha-2', 'Alpha', ['pid_dana', 'Dana']),
        seat('bravo-1', 'Bravo', ['pid_cal', 'Cal']),
      ];
      show('pid_dana', battle, pausedFor('bravo-1', 'alpha-1'));
      expect(screen.getByTestId('match-pause-overlay')).toHaveTextContent(
        'Waiting for Cal to reconnect.',
      );
      fireEvent.click(
        overlay().getByRole('button', { name: 'Take Over For Cal' }),
      );
      expect(onTakeOver).toHaveBeenCalledWith('alpha-1');
      expect(
        overlay().getByRole('button', {
          name: 'Let The Computer Play For Cal',
        }),
      ).toBeEnabled();
    });

    it('offers nothing to a player who is not the host', () => {
      show('pid_cal', battle, pausedFor('alpha-2'));
      expect(overlay().queryByRole('button', { name: /For Bea/ })).toBeNull();
    });
  });
});
