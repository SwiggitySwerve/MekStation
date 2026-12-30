/**
 * Co-op mission: each player reads who commands whose units, and orders are
 * offered only for a unit this player commands.
 */
import '@testing-library/jest-dom';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import Link from 'next/link';

import type { IMatchPausedInfo } from '@/hooks/useMultiplayerSession';
import type {
  IGameSession,
  IUnitControlChangedPayload,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { IAwayState } from '@/types/multiplayer/Protocol';

import { size } from '@/components/gameplay/compactBattle/__tests__/sharedBattle.test-helpers';
import { lastOrderNotice } from '@/hooks/multiplayerNotices';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import {
  COMMAND_RETURNS_REASON,
  teammateActiveReason,
} from '@/lib/multiplayer/unitControlNotice';
import { GamePhase, GameSide } from '@/types/gameplay/GameSessionInterfaces';
import {
  createGameEndedEvent,
  createPhaseChangedEvent,
  createPlayerDeviceChangedEvent,
  createUnitControlChangedEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  getActivePhaseUnitId,
  lockMovement,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import {
  chooseFirstMover,
  rollInitiative,
} from '@/utils/gameplay/turnSequence';

import { NetworkedGameSurface } from '../NetworkedGameSurface';
import {
  MatchPauseOverlay,
  MissionTakeOver,
} from '../NetworkedGameSurface.overlays';
import { useNativeDialogStub } from './nativeDialog.test-support';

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
function crewBattle(
  condition = 'elimination',
  atInitiative = false,
): IGameSession {
  const created = createGameSession(
    {
      // Rows two from the middle keep every unit inside a radius 4 board.
      mapRadius: 4,
      deployRow: 2,
      turnLimit: 0,
      victoryConditions: [condition],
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
  const started = startGame(created, GameSide.Player);
  if (atInitiative) return started;
  const dice = [6, 6, 1, 1];
  const rolled = rollInitiative(started, undefined, () => dice.shift()!);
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
  onAway = jest.fn(),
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
      onAway={onAway}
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

const DEVICE_CHANGE = 'Bea switched devices. They kept their seat';
const DEVICE_NOTICE = `${DEVICE_CHANGE}.`;

describe('co-op unit control on the battle screen', () => {
  const battle = crewBattle();
  const taken = control(battle, 'pid_host', 'owner-disconnected');

  it('shows the switch in history alone while reading the log', () => {
    const changed = appendEvent(
      battle,
      createPlayerDeviceChangedEvent(battle, 'Bea'),
    );
    renderFor('pid_host', changed);
    fireEvent.click(screen.getByTestId('compact-menu'));
    fireEvent.click(screen.getByTestId('event-log-toggle'));
    expect(screen.getByTestId('event-log-content')).toHaveTextContent(
      DEVICE_CHANGE,
    );
    expect(screen.queryByText(DEVICE_NOTICE)).toBeNull();
    fireEvent.click(screen.getByTestId('event-log-close'));
    expect(screen.getByText(DEVICE_NOTICE)).not.toBeVisible();
    fireEvent.click(
      screen.getByRole('button', { name: /Show .* unread message/ }),
    );
    expect(screen.getByText(DEVICE_NOTICE)).toBeVisible();
  });

  it('keeps the last switch off the result when play ends in the same phase', () => {
    const changed = appendEvent(
      battle,
      createPlayerDeviceChangedEvent(battle, 'Bea'),
    );
    renderFor(
      'pid_guest',
      appendEvent(
        changed,
        createGameEndedEvent(
          changed.id,
          changed.events.length,
          changed.currentState.turn,
          changed.currentState.phase,
          GameSide.Player,
          'concede',
        ),
      ),
    );
    expect(screen.queryByText(DEVICE_NOTICE)).toBeNull();
    fireEvent.click(screen.getByTestId('compact-menu'));
    fireEvent.click(screen.getByTestId('event-log-toggle'));
    expect(screen.getByTestId('event-log-content')).toHaveTextContent(
      DEVICE_CHANGE,
    );
  });

  it('shows a device change on the hosted board until the next phase', () => {
    const changed = appendEvent(
      battle,
      createPlayerDeviceChangedEvent(battle, 'Bea'),
    );
    renderFor('pid_host', changed);
    expect(screen.getByText(DEVICE_NOTICE)).not.toBeVisible();
    fireEvent.click(
      screen.getByRole('button', { name: /Show .* unread message/ }),
    );
    expect(screen.getByText(DEVICE_NOTICE)).toBeVisible();
    cleanup();
    renderFor(
      'pid_host',
      appendEvent(
        changed,
        createPhaseChangedEvent(
          changed.id,
          changed.events.length,
          changed.currentState.turn,
          GamePhase.Movement,
          GamePhase.WeaponAttack,
        ),
      ),
    );
    expect(screen.queryByText(DEVICE_NOTICE)).toBeNull();
  });

  it('starts with one of the crew active and nothing to announce', () => {
    expect(battle.currentState.phase).toBe(GamePhase.Movement);
    expect(getActivePhaseUnitId(battle)).toBe('player-1');
    renderFor('pid_guest', battle);
    expect(
      screen.getByTestId('unit-control-announcement'),
    ).toBeEmptyDOMElement();
    expect(screen.queryByTestId('unit-control-notice')).toBeNull();
    expect(screen.queryByText(TEAMMATE_ACTIVE_REASON)).toBeNull();
  });

  it.each([
    [
      'pid_host',
      'A teammate is away. You now command Atlas and Locust until the next phase after they return.',
    ],
    [
      'pid_ally',
      'A player is away. The host now commands Atlas and Locust until the next phase after they return.',
    ],
    [
      'pid_guest',
      'The host commands Atlas and Locust. You regain control next phase.',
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
    const onAway = jest.fn();
    renderFor('pid_ally', battle, 'pid_ally', 'coop:pid_guest', onAway);
    const takeover = screen.getByRole('button', {
      name: /^Take Over .*Atlas.*Locust/,
    });
    expect(takeover.textContent).toBe('');
    expect(takeover.closest('[data-battle-row]')).toHaveTextContent(
      /Atlas.*Locust/,
    );
    fireEvent.click(takeover);
    expect(onAway).toHaveBeenCalledWith({
      kind: 'TakeOver',
      slotId: 'coop:pid_guest',
    });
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
    expect(notice()).toHaveTextContent(
      'A teammate commands Locust. You regain control next phase.',
    );
  });

  it.each([
    ['pid_guest', 'Welcome back. You command Atlas and Locust again.'],
    ['pid_host', 'A player is back and commands Atlas and Locust again.'],
  ])('tells %s when the units go back', (playerId, sentence) => {
    renderFor(playerId, control(taken, 'pid_guest', 'owner-returned'));
    expect(notice()).toHaveTextContent(sentence);
    expect(notice()).not.toBeVisible();
    const announcement = screen.getByTestId('unit-control-announcement');
    expect(announcement).toHaveRole('status');
    expect(announcement.textContent).toBe(sentence);
    expect(
      announcement.closest('[hidden], [inert], [aria-hidden="true"]'),
    ).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: /Show .* unread message/ }),
    );
    expect(notice()).toBeVisible();
    expect(screen.getByTestId('unit-control-announcement')).toBe(announcement);
  });

  it('keeps a teammate’s return in the log while I wait for the next phase', () => {
    const bothAway = control(taken, 'pid_host', 'owner-disconnected', [
      'player-3',
    ]);
    renderFor('pid_ally', control(bothAway, 'pid_guest', 'owner-returned'));
    expect(notice().firstElementChild).toHaveTextContent(
      'The host commands Awesome. You regain control next phase.',
    );
    expect(notice().children).toHaveLength(1);
    fireEvent.click(screen.getByTestId('compact-menu'));
    fireEvent.click(screen.getByTestId('event-log-toggle'));
    const history = screen.getByTestId('event-log-content');
    expect(history).toHaveTextContent(/Atlas.*player is back/);
    expect(history).toHaveTextContent(/Locust.*player is back/);
  });

  it('announces only my own handback in a success banner when two players return', () => {
    const bothAway = control(taken, 'pid_host', 'owner-disconnected', [
      'player-3',
    ]);
    const guestBack = control(bothAway, 'pid_guest', 'owner-returned');
    renderFor(
      'pid_ally',
      control(guestBack, 'pid_ally', 'owner-returned', ['player-3']),
    );
    expect(notice().firstElementChild).toHaveTextContent(
      'Welcome back. You command Awesome again.',
    );
    expect(notice()).toHaveAttribute('data-battle-message', 'news');
    expect(notice().children).toHaveLength(1);
  });

  it('names the local turn, including the computer standing in for this player', () => {
    renderFor('pid_guest', battle);
    const ownTurn = screen.getByText('Your Turn', {
      selector: '[role="status"]',
    });
    expect(ownTurn.closest('[data-battle-window="round"]')).not.toBeNull();
    expect(ownTurn).not.toHaveAttribute('data-side');
    expect(ownTurn.children).toHaveLength(0);
    cleanup();
    renderFor('pid_guest', control(battle, 'computer', 'owner-disconnected'));
    const bar = screen
      .getByTestId('compact-status')
      .closest('[data-battle-window="round"]');
    expect(bar).toHaveTextContent('Computer');
    expect(bar).not.toHaveTextContent('Opponent’s Turn');
    expect(screen.getByTestId('sp-advance-phase-button')).toBeDisabled();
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
  it('brings a new team takeover out of options once, without submitting it', () => {
    const owners = new Map(OWNERS).set('player-1', 'pid_host');
    const onTakeOver = jest.fn();
    const units = crewBattle().currentState.units;
    const view = (pendingSlots: string[]) => (
      <MatchPauseOverlay
        info={{
          reason: 'peer-pending',
          pendingSlots,
          graceRemainingMs: 0,
          pendingExpiresAtMs: null,
        }}
        rejoin={<button>Network Help</button>}
      >
        <MissionTakeOver
          pendingSlots={pendingSlots}
          hostPlayerId="pid_host"
          onTakeOver={onTakeOver}
          owners={owners}
          units={units}
          unitName={(id) => id}
        />
      </MatchPauseOverlay>
    );
    const { rerender } = render(view(['coop:pid_guest']));
    const toggle = screen.getByRole('button', { name: 'Pause Options' });
    fireEvent.click(toggle);
    rerender(view(['coop:pid_guest', 'coop:pid_ally']));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveFocus();
    expect(screen.getAllByRole('button', { name: /Take Over/ })).toHaveLength(
      2,
    );
    fireEvent.click(toggle);
    rerender(view(['coop:pid_ally', 'coop:pid_guest']));
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(onTakeOver).not.toHaveBeenCalled();
  });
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
    expect(overlay).toHaveTextContent('A teammate is away');
    expect(overlay).toHaveTextContent(
      'A teammate takes over until they return',
    );
    expect(overlay).not.toHaveTextContent('pid_guest');
    expect(screen.getByTestId('match-pause-countdown')).toHaveTextContent(
      '30s',
    );
  });

  it('shows no countdown once the reconnect time is over', () => {
    pause(0, ['coop:pid_guest', 'coop:pid_ally']);
    expect(screen.getByTestId('match-pause-overlay')).toHaveTextContent(
      '2 teammates are away',
    );
    expect(screen.queryByTestId('match-pause-countdown')).toBeNull();
  });

  it('says of a hosted match that nobody loses for being away', () => {
    pause(0, ['bravo-1']);
    const overlay = screen.getByTestId('match-pause-overlay');
    expect(overlay).toHaveTextContent('Waiting for a player');
    expect(overlay).not.toHaveTextContent('bravo-1');
    expect(overlay).toHaveTextContent(/nobody loses for being away/i);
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
    graceRemainingMs: 0,
    pendingExpiresAtMs: null,
  });
  const onAway = jest.fn();
  const onSendGameIntent = jest.fn(() => true);
  beforeEach(() => {
    jest.clearAllMocks();
    seats = everyone;
  });

  function show(
    playerId: string,
    session: IGameSession = battle,
    pausedInfo: IMatchPausedInfo | null = null,
    away?: IAwayState,
    { spectator = false, backgroundRecovery = false, withExit = false } = {},
    intentError: ReturnType<typeof lastOrderNotice> = null,
  ) {
    const page = (state = away) => (
      <NetworkedGameSurface
        spectator={spectator}
        roomHeader={
          withExit ? (
            <Link href="/multiplayer">Back to Multiplayer</Link>
          ) : undefined
        }
        fitViewport
        mirrorSession={buildMirrorSession(session.events)}
        mirrorEvents={session.events}
        seats={seats}
        playerId={playerId}
        hostPlayerId="pid_dana"
        clientLifecycle={
          backgroundRecovery
            ? {
                ready: false,
                backgroundRecovery,
                pendingIntentCount: 0,
                blockedBySequenceCollision: false,
                reconnectScheduled: false,
                recoveringFromGap: false,
              }
            : undefined
        }
        status={pausedInfo ? 'paused' : 'ready'}
        pausedInfo={pausedInfo}
        closedInfo={null}
        intentError={intentError}
        onClearIntentError={jest.fn()}
        onSendGameIntent={onSendGameIntent}
        onAway={onAway}
        away={state}
        disconnectedSlots={pausedInfo?.pendingSlots}
      />
    );
    const view = render(page());
    return (next: IAwayState) => view.rerender(page(next));
  }

  function expectAboveMap(element: HTMLElement) {
    const viewport = screen.getByTestId('networked-map-viewport');
    const board = screen
      .getByTestId('compact-menu')
      .closest<HTMLElement>('[data-battle-root]');
    expect(viewport).toContainElement(element);
    expect(board).toContainElement(element);
    expect(element.closest('[data-map-label-inset]')).not.toBeNull();
    expect(element.closest('[data-battle-window="round"]')).not.toBeNull();
  }

  function expectViewerSide(roster: HTMLElement, side: string) {
    const label = screen.getByText('You · ' + side);
    expect(label).toBeVisible();
    expect(roster).not.toContainElement(label);
    expect(roster).toHaveAccessibleDescription('You · ' + side);
  }

  it.each([
    ['pid_cal', 'Bravo', 'Alpha'],
    ['pid_bea', 'Alpha', 'Bravo'],
  ])(
    'identifies only %s’s own side beside the roster control even on Dana’s turn',
    (id, own, other) => {
      show(id);
      const roster = screen.getByTestId('compact-focus');
      expectViewerSide(roster, own);
      expect(screen.queryByText('You · ' + other)).toBeNull();
      expect(roster).not.toHaveTextContent(other);
      expect(roster).not.toHaveTextContent(/pid_|Dana|Bea|Cal/);
      const side = screen.getByText('You · ' + own);
      openDetails();
      expect(screen.getByTestId('networked-surface-side')).toBeVisible();
      expect(screen.getByText('You · ' + own)).toBe(side);
      expectViewerSide(roster, own);
      expect(screen.queryByText('You · ' + other)).toBeNull();
    },
  );

  it.each([
    ['pid_dana', lockMovement(battle, 'player-1'), 'Marauder', 'Alpha'],
    ['pid_cal', battle, 'Atlas', 'Bravo'],
  ] as const)(
    'distinguishes the enemy %s sees from their own side',
    (player, turn, name, own) => {
      show(player, turn);
      const roster = screen.getByTestId('compact-focus');
      expect(
        within(roster).getByText(name, { selector: 'strong' }),
      ).toBeVisible();
      expect(within(roster).getByText('Viewing Enemy')).toBeVisible();
      expect(roster).toHaveAccessibleName(`Viewing Enemy ${name}, team roster`);
      expectViewerSide(roster, own);
    },
  );

  it('drops the enemy label when the camera returns to an ally on the enemy turn', () => {
    show('pid_dana', lockMovement(battle, 'player-1'));
    const roster = screen.getByTestId('compact-focus');
    expect(roster).toHaveAccessibleName('Viewing Enemy Marauder, team roster');
    fireEvent.click(roster);
    fireEvent.click(
      within(screen.getByTestId('compact-panel')).getByRole('button', {
        name: /^Focus on Atlas/,
      }),
    );
    expect(roster).toHaveAccessibleName('Viewing Atlas, team roster');
    expect(roster).not.toHaveTextContent('Enemy');
    expect(roster).toHaveAccessibleDescription('You · Alpha');
    expect(onSendGameIntent).not.toHaveBeenCalled();
  });

  it('identifies a returning guest before the first roll, beside the Forces button', () => {
    show('pid_cal', crewBattle('elimination', true));
    const forces = screen.getByTestId('compact-focus');
    expect(forces).toHaveAccessibleName('Forces, team roster');
    expectViewerSide(forces, 'Bravo');
    expect(forces).toHaveAttribute('aria-expanded', 'false');
  });

  it('never labels the board’s default side as a spectator’s own', () => {
    show('pid_watcher', battle, null, undefined, { spectator: true });
    const roster = screen.getByTestId('compact-focus');
    expect(screen.queryByText(/^You ·/)).toBeNull();
    expect(roster).not.toHaveAccessibleDescription(/You ·/);
    expect(roster).not.toHaveTextContent('Enemy');
    openDetails();
    expect(screen.getByTestId('networked-surface-side')).not.toHaveTextContent(
      'You ·',
    );
  });

  it('puts the spectator exit before the phase explanation without offering orders', () => {
    show('pid_watcher', battle, null, undefined, {
      spectator: true,
      withExit: true,
    });
    openDetails();
    const details = within(screen.getByTestId('networked-surface-side'));
    const exit = details.getByRole('link', { name: 'Back to Multiplayer' });
    const hint = details.getByRole('button', { name: 'Phase instructions' });
    expect(exit).toAppearBefore(hint);
    expect(
      details.getByRole('group', { name: 'Phase Guide' }),
    ).toContainElement(hint);
    expect(details.queryByRole('group', { name: 'Actions' })).toBeNull();
    fireEvent.click(hint);
    expect(details.getByText(/Routes stay on the map/)).toBeVisible();
    expect(onSendGameIntent).not.toHaveBeenCalled();
  });

  it('offers orders to the player whose unit is up', () => {
    show('pid_dana');
    expect(screen.queryByText(/commands the active unit/)).toBeNull();
    expect(screen.queryByText('Waiting for Dana')).toBeNull();
  });

  it.each([false, true])(
    'keeps the active teammate’s explanation during background recovery (%s)',
    (refreshing) => {
      show('pid_bea', battle, null, undefined, {
        backgroundRecovery: refreshing,
      });
      expect(screen.queryByText(/Catching up|orders are paused/i)).toBeNull();
      expect(
        screen.getAllByRole('button', { name: 'Waiting for Dana' })[0],
      ).toHaveAccessibleDescription(teammateActiveReason('Dana'));
      expect(
        screen
          .getAllByRole('status')
          .filter((each) => each.textContent === teammateActiveReason('Dana')),
      ).toHaveLength(1);
      expect(
        screen.getAllByRole('button', { name: 'Waiting for Dana' })[0],
      ).toBeDisabled();
      expect(screen.queryByRole('button', { name: /pass/i })).toBeNull();
    },
  );

  const openDetails = () => {
    fireEvent.click(screen.getByTestId('compact-menu'));
    fireEvent.click(screen.getByRole('button', { name: 'Match Details' }));
  };

  it.each([
    [390, 844],
    [844, 390],
  ])(
    'keeps the side on the roster alone in %d by %d Match Details',
    (width, height) => {
      const { innerWidth, innerHeight } = window;
      try {
        size(width, height);
        show('pid_dana');
        openDetails();
        expectViewerSide(screen.getByTestId('compact-focus'), 'Alpha');
        expect(
          screen.getByTestId('networked-surface-side'),
        ).not.toHaveTextContent('You · Alpha');
      } finally {
        size(innerWidth, innerHeight);
      }
    },
  );

  it('shows phase instructions only on request beside the match actions', () => {
    show('pid_dana');
    openDetails();
    const details = within(screen.getByTestId('networked-surface-side'));
    const hint = details.getByText(
      /Routes stay on the map until movement locks/,
    );
    expect(hint).not.toBeVisible();
    const toggle = details.getByRole('button', { name: 'Phase instructions' });
    expect(toggle.querySelector('[data-icon-name="info"]')).not.toBeNull();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(hint).toBeVisible();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(toggle);
    expect(hint).not.toBeVisible();
    expect(onSendGameIntent).not.toHaveBeenCalled();
  });

  it.each([
    ['pid_dana', 'Host', 'You resolve orders', 'You see private details'],
    ['pid_cal', 'Guest player', 'Host checks orders', 'You see public results'],
  ])(
    'shows %s their actions before their permissions',
    (player, role, path, access) => {
      show(player, crewBattle('custom:Hold the bridge.'));
      openDetails();
      const details = within(screen.getByTestId('networked-surface-side'));
      const authority = details.getByRole('group', {
        name: 'Command authority',
      });
      for (const fact of [role, path, access]) {
        expect(within(authority).getByText(fact)).toBeVisible();
      }
      expect(details.getByRole('group', { name: 'Actions' })).toContainElement(
        details.getByTestId('declare-result'),
      );
      expect(details.getByTestId('declare-result')).toAppearBefore(authority);
      if (player === 'pid_cal') {
        expect(details.queryByText('GM-private')).toBeNull();
        expect(details.queryByText('You see private details')).toBeNull();
        expect(details.queryByText('GM Tools')).toBeNull();
        expect(details.queryByTestId('networked-gm-correction')).toBeNull();
        expect(
          details.queryByTestId('networked-gm-rewind-controls'),
        ).toBeNull();
      }
    },
  );

  it('keeps GM tools together after player actions and before routine sync', () => {
    show('pid_dana');
    openDetails();
    const tools = screen.getByRole('group', { name: 'GM Tools' });
    expect(tools).toHaveAttribute('data-battle-row');
    expect(
      within(tools).getByText('GM Tools').closest('[data-battle-row]'),
    ).toBe(tools);
    expect(screen.getByTestId('concede-button')).toAppearBefore(tools);
    expect(
      within(tools).getByRole('button', { name: 'Rewind Battle…' }),
    ).toBeVisible();
    expect(
      within(tools).getByRole('button', { name: 'Correct a Value' }),
    ).toBeVisible();
    expect(tools).toAppearBefore(
      screen.getByTestId('tactical-lifecycle-state'),
    );
  });

  it('marks Eject as a loss and asks before sending the order', () => {
    show('pid_dana');
    openDetails();
    const eject = screen.getByRole('button', { name: 'Eject Atlas' });
    expect(eject).toHaveAttribute('data-battle-action', 'danger');
    fireEvent.click(eject);
    expect(screen.getByTestId('eject-button-cancel')).toHaveFocus();
    expect(onSendGameIntent).not.toHaveBeenCalled();
  });

  it('keeps one live synchronization message when Match Details opens', () => {
    show('pid_dana');
    const status = () => screen.getByTestId('tactical-lifecycle-state');
    const message = screen.getByTestId(
      'tactical-lifecycle-message',
    ).textContent!;
    expect(status().closest('.sr-only')).not.toBeNull();
    openDetails();
    expect(screen.getAllByText(message)).toHaveLength(1);
    expect(screen.getByTestId('networked-surface-side')).toContainElement(
      status(),
    );
    expect(status().closest('.sr-only')).toBeNull();
    expect(status()).toHaveAttribute('aria-live', 'polite');
  });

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
    show('pid_bea', taken);
    expect(notice().textContent).toBe('You regain Locust next phase.');
    expect(notice()).toHaveAttribute('data-battle-message', 'waiting');
    cleanup();
    show('pid_cal', taken);
    expectAboveMap(notice());
    expect(notice()).toHaveTextContent(
      'Bea is away. Dana now commands Locust until the next phase after they return.',
    );
  });

  it('puts the result and concession ahead of routine sync status', () => {
    show('pid_dana', crewBattle('custom:Hold the bridge.'));
    openDetails();
    const details = within(screen.getByTestId('networked-surface-side'));
    const status = details.getByText('Connected');
    expect(details.getByTestId('declare-result')).toAppearBefore(status);
    expect(details.getByTestId('concede-button')).toAppearBefore(status);
  });

  it('keeps team consent separate from a result claim', () => {
    show('pid_dana', crewBattle('custom:Hold the bridge.'));
    openDetails();
    const proposal = screen.getByTestId('declare-result');
    fireEvent.click(within(proposal).getByText('Propose Result'));
    const concession = screen.getByRole('group', { name: 'Concession' });
    const concede = within(concession).getByRole('button', {
      name: 'Propose to Concede',
    });
    expect(proposal).not.toContainElement(concede);
    expect(concede).toBeEnabled();
    const reason = within(concession).getByText(/Only your side sees this/);
    expect(reason).toBeVisible();
    expect(reason).toHaveTextContent(
      'Only your side sees this proposal. All teammates here and fighting must agree.',
    );
    // Keep the reason beside the button, with wrapping for very narrow panels.
    expect(concession).toHaveClass('flex', 'flex-wrap', 'items-center');
    expect(reason).not.toHaveClass('basis-full');
    expect(reason).toAppearBefore(concede);
    expect(concede).toHaveAccessibleDescription(reason.textContent!);
    expect(
      within(proposal).getByRole('button', { name: 'Propose Win' }),
    ).toBeEnabled();
    expect(onSendGameIntent).not.toHaveBeenCalled();
  });

  it('explains the loss before a player opens the separate confirmation', () => {
    show('pid_cal', crewBattle('custom:Hold the bridge.'));
    openDetails();
    const concede = screen.getByRole('button', { name: 'Concede' });
    expect(concede).toHaveAccessibleDescription(
      'Your side loses if you confirm.',
    );
    fireEvent.click(concede);
    expect(screen.getByTestId('concede-button-cancel')).toHaveFocus();
    expect(onSendGameIntent).not.toHaveBeenCalled();
  });

  describe('giving up with a teammate who still fights', () => {
    useNativeDialogStub();
    const votes = (...by: string[]): IAwayState => ({
      marked: [],
      votes: by.map((id) => ({
        slotId: id === 'pid_dana' ? 'alpha-1' : 'alpha-2',
        by: id,
        standIn: 'gives-up',
      })),
    });
    const button = (name: string) => screen.queryByRole('button', { name });

    const receipt = (declined: boolean) =>
      lastOrderNotice({
        order: {
          kind: 'Intent',
          matchId: battle.id,
          playerId: 'pid_bea',
          ts: '2026-05-19T00:00:00.000Z',
          intentId: 'earlier',
          intent: declined
            ? { kind: 'DeclineConcede', side: 'player', proposalNumber: 1 }
            : { kind: 'AdvancePhase' },
        },
        answer: { result: 'unconfirmed' },
      });

    it('keeps a closed proposal in history without displacing current command information', () => {
      const absence = control(battle, 'pid_dana', 'owner-disconnected', [
        'player-2',
      ]);
      const update = show(
        'pid_bea',
        absence,
        null,
        undefined,
        {},
        receipt(true),
      );
      const history = screen.getByTestId('intent-notice-toast');
      expect(notice()).toBeVisible();
      expect(history).not.toBeVisible();
      fireEvent.click(
        screen.getByRole('button', { name: /Show .* unread message/ }),
      );
      expect(history).toBeVisible();
      expect(history).toHaveTextContent(/proposal.*closed/i);
      expect(history).toHaveTextContent('Decline Concession');
      expect(history).not.toHaveTextContent(/trying again|accepted|refused/i);
      fireEvent.click(screen.getByRole('button', { name: 'Close messages' }));
      update(votes('pid_dana'));
      expect(screen.getByTestId('intent-notice-toast')).toHaveAttribute(
        'data-battle-message',
        'recovery',
      );
      const other = votes('pid_dana');
      update({
        ...other,
        votes: other.votes.map((vote) => ({ ...vote, proposalNumber: 2 })),
      });
      expect(screen.getByTestId('intent-notice-toast')).toHaveAttribute(
        'data-battle-message',
        'news',
      );
    });

    it('still warns about a real order when a proposal has gone away', () => {
      show('pid_bea', battle, null, undefined, {}, receipt(false));
      const order = screen.getByTestId('intent-notice-toast');
      expect(order).toBeVisible();
      expect(order).toHaveTextContent(
        'Could not verify your order: End Phase.',
      );
    });

    it('does not paint an inert receipt behind the pause prompt', () => {
      show(
        'pid_bea',
        battle,
        pausedFor('alpha-1'),
        undefined,
        {},
        receipt(true),
      );
      expect(screen.getByTestId('match-pause-overlay')).toBeVisible();
      expect(screen.queryByTestId('intent-notice-toast')).toBeNull();
    });

    it.each(['pid_dana', 'pid_bea'])(
      'lets the remaining player answer or withdraw a vote from %s',
      (by) => {
        show('pid_dana', battle, pausedFor('alpha-2'), votes(by));
        fireEvent.click(button('Pause Options')!);
        const label = by === 'pid_dana' ? 'Take Back' : 'Decline';
        expect(button(label)).toBeVisible();
        fireEvent.click(button(label)!);
        expect(onAway).toHaveBeenCalledWith({
          kind: 'DeclineConcede',
          proposalNumber: 1,
          side: 'player',
        });
      },
    );

    it('lets approving teammates explicitly finish after a third player leaves', () => {
      seats = [...everyone, seat('alpha-3', 'Alpha', ['pid_dee', 'Dee'])];
      show(
        'pid_dana',
        battle,
        pausedFor('alpha-3'),
        votes('pid_dana', 'pid_bea'),
      );
      fireEvent.click(button('Pause Options')!);
      expect(button('Take Back')).toBeVisible();
      expect(button('Concede')).toBeVisible();
      expect(screen.getByTestId('match-pause-overlay')).toHaveTextContent(
        'All required votes in.',
      );
      expect(screen.getByTestId('match-pause-overlay')).toHaveTextContent(
        /your side loses/i,
      );
      fireEvent.click(button('Concede')!);
      expect(onSendGameIntent).not.toHaveBeenCalled();
      fireEvent.click(screen.getByTestId('concede-button-confirm'));
      expect(onSendGameIntent).toHaveBeenCalledWith(
        expect.objectContaining({
          payload: { side: 'player', proposalNumber: 1 },
        }),
      );
    });

    it('names the pending teammate whose vote will stop counting after grace', () => {
      show('pid_dana', battle, pausedFor('alpha-2'), {
        ...votes('pid_dana'),
        reconnecting: ['pid_bea'],
      });
      fireEvent.click(button('Pause Options')!);
      const notice = screen.getByTestId('concession-notice');
      expect(notice).toHaveTextContent('Waiting for Bea’s vote.');
      expect(notice).toHaveTextContent(
        'If Bea stays offline for 20 seconds, their vote is no longer needed.',
      );
      expect(button('Concede')).toBeNull();
    });

    it('keeps a proposal distinct from an irreversible concession during grace', () => {
      show('pid_dana', battle, pausedFor('alpha-2'), {
        marked: [],
        votes: [],
        reconnecting: ['pid_bea'],
      });
      fireEvent.click(button('Pause Options')!);
      const propose = button('Propose to Concede')!;
      fireEvent.click(propose);
      expect(screen.getByTestId('concede-button-confirm')).toHaveAttribute(
        'data-danger-confirm',
      );
      expect(screen.getByTestId('concede-button-cancel')).toHaveAttribute(
        'data-battle-action',
        'quiet',
      );
      expect(propose).toHaveAttribute('data-battle-action', 'quiet');
      expect(onSendGameIntent).not.toHaveBeenCalled();
    });

    it('replaces the inline vote choices and returns focus when cancelled', () => {
      show('pid_bea', battle, null, votes('pid_dana'));
      const notice = screen.getByTestId('concession-notice');
      const board = screen
        .getByTestId('compact-menu')
        .closest<HTMLElement>('[data-battle-root]')!;
      expect(board).toContainElement(notice);
      expect(notice.closest('[data-battle-window="round"]')).not.toBeNull();
      expect(screen.getByTestId('networked-map-viewport')).toContainElement(
        notice,
      );
      const agree = button('Agree to Concede')!;
      expect(button('Decline')).toAppearBefore(agree);
      expect(agree).toHaveAttribute('data-battle-action', 'danger');
      fireEvent.click(agree);
      expect(agree).not.toBeVisible();
      expect(notice).not.toHaveTextContent('Dana wants to concede.');
      expect(
        screen.getByText(teammateActiveReason('Dana'), {
          selector: '[role="status"]',
        }),
      ).toHaveClass('sr-only');
      const waiting = screen.getByTestId('sp-advance-phase-button');
      expect(waiting).toHaveAccessibleName('Waiting for Dana');
      expect(waiting).toHaveTextContent('Dana’s Turn');
      expect(within(waiting).getByText('Atlas')).toBeVisible();
      expect(waiting).toHaveAccessibleDescription(teammateActiveReason('Dana'));
      expect(button('Decline')).toBeNull();
      expect(screen.getByTestId('concede-button-cancel')).toHaveFocus();
      fireEvent.keyDown(screen.getByTestId('concede-button-cancel'), {
        key: 'Escape',
      });
      expect(agree).toHaveFocus();
      expect(notice).toHaveTextContent('Dana wants to concede.');
      expect(button('Decline')).toBeVisible();
      expect(onSendGameIntent).not.toHaveBeenCalled();
      expect(onAway).not.toHaveBeenCalled();
    });

    it.each([null, pausedFor('bravo-1')])(
      'disarms a replaced proposal and answers only its successor (%j)',
      (pause) => {
        const first = votes('pid_dana');
        const update = show('pid_bea', battle, pause, first);
        if (pause) fireEvent.click(button('Pause Options')!);
        fireEvent.click(button('Agree to Concede')!);
        expect(screen.getByTestId('concede-button-confirm')).toBeVisible();
        update({
          ...first,
          votes: first.votes.map((vote) => ({ ...vote, proposalNumber: 2 })),
        });
        expect(screen.queryByTestId('concede-button-confirm')).toBeNull();
        expect(onSendGameIntent).not.toHaveBeenCalled();
        fireEvent.click(button('Decline')!);
        expect(onAway).toHaveBeenCalledWith({
          kind: 'DeclineConcede',
          side: 'player',
          proposalNumber: 2,
        });
        fireEvent.click(button('Agree to Concede')!);
        fireEvent.click(screen.getByTestId('concede-button-confirm'));
        expect(onSendGameIntent).toHaveBeenCalledWith(
          expect.objectContaining({
            payload: { side: 'player', proposalNumber: 2 },
          }),
        );
      },
    );

    it('starts with a proposal', () => {
      show('pid_dana');
      openDetails();
      fireEvent.click(button('Propose to Concede')!);
      expect(button('Propose to Concede')).toBeNull();
      expect(button('Send Proposal')).toBeVisible();
      expect(screen.getByTestId('concede-button-confirm')).toHaveAttribute(
        'data-danger-confirm',
      );
      expect(
        screen.getByText(/^Only your side sees this proposal\./),
      ).toBeVisible();
      fireEvent.click(screen.getByTestId('concede-button-confirm'));
      expect(onSendGameIntent).toHaveBeenCalledTimes(1);
      expect(onSendGameIntent).toHaveBeenCalledWith(
        expect.objectContaining({
          payload: { side: 'player', proposalOnly: true },
        }),
      );
      expect(screen.queryByTestId('networked-surface-side')).toBeNull();
    });

    it.each([
      ['on the board', null],
      ['during a pause', pausedFor('bravo-1')],
    ])('asks the teammate to agree or to decline, %s', (_where, paused) => {
      show('pid_bea', battle, paused, votes('pid_dana'));
      if (paused) fireEvent.click(button('Pause Options')!);
      expect(screen.getByText('Team Only')).toBeVisible();
      expect(screen.getByText('Dana wants to concede.')).toBeVisible();
      expect(button('Propose to Concede')).toBeNull();
      fireEvent.click(button('Decline')!);
      expect(onAway).toHaveBeenLastCalledWith({
        kind: 'DeclineConcede',
        proposalNumber: 1,
        side: 'player',
      });
      const agree = button('Agree to Concede')!;
      expect(button('Decline')).toAppearBefore(agree);
      expect(agree).toHaveAttribute('data-battle-action', 'danger');
      fireEvent.click(agree);
      expect(screen.getByTestId('concede-button-confirm')).toHaveAttribute(
        'data-battle-action',
        'danger',
      );

      expect(
        screen.getByRole('group', {
          name: 'Agree to Concede?',
        }),
      ).toHaveAccessibleDescription(
        'If all teammates agree, your side loses at once.',
      );
      expect(onSendGameIntent).not.toHaveBeenCalled();
      fireEvent.click(screen.getByTestId('concede-button-confirm'));
      expect(onSendGameIntent).toHaveBeenCalledTimes(1);
    });

    it('tells the proposer who has not answered, and lets them take it back', () => {
      show('pid_dana', battle, null, votes('pid_dana'));
      expect(screen.getByText('Team Only')).toBeVisible();
      expect(
        screen.getByText('You want to concede. Waiting for Bea’s vote.'),
      ).toBeVisible();
      expect(button('Agree to Concede')).toBeNull();
      fireEvent.click(button('Take Back')!);
      expect(onAway).toHaveBeenLastCalledWith({
        kind: 'DeclineConcede',
        proposalNumber: 1,
        side: 'player',
      });
    });
  });

  describe('while a player is away', () => {
    useNativeDialogStub();
    const overlay = () => within(screen.getByTestId('match-pause-overlay'));

    const press = (name: string) =>
      fireEvent.click(overlay().getByRole('button', { name }));
    const text = () => screen.getByTestId('match-pause-overlay');

    it('lets a teammate take over, who need not be the host', () => {
      show('pid_bea', battle, pausedFor('alpha-1'));
      expect(text()).toHaveTextContent('Dana is away');
      expect(text()).toHaveTextContent('Choose a substitute');
      expect(text()).not.toHaveTextContent('Controls are disabled');
      for (const name of [
        'Take Over For Dana',
        'Let The Computer Play For Dana',
      ]) {
        const action = overlay().getByRole('button', { name });
        expect(action.closest('[data-battle-scroll]')).toBeNull();
        expect(action).toHaveAttribute('title', name);
        expect(action.textContent).toBe('');
      }
      press('Take Over For Dana');
      expect(onAway).toHaveBeenLastCalledWith({
        kind: 'TakeOver',
        slotId: 'alpha-1',
        playerId: 'pid_bea',
      });
      press('Let The Computer Play For Dana');
      expect(onAway).toHaveBeenLastCalledWith({
        kind: 'MarkSeatAi',
        slotId: 'alpha-1',
      });
    });

    it('asks the other side only for the computer, and all of them', () => {
      show('pid_dana', battle, pausedFor('bravo-1'), {
        marked: [],
        votes: [{ slotId: 'bravo-1', by: 'pid_bea', standIn: 'computer' }],
      });
      expect(overlay().queryByRole('button', { name: /Take Over/ })).toBeNull();
      expect(text()).toHaveTextContent('You and Bea must agree');
      expect(text()).toHaveTextContent('Bea chose the computer.');
      expect(text()).toHaveTextContent('Computer plays?');
      expect(
        overlay().getByRole('button', {
          name: 'Agree to Computer Control for Cal',
        }),
      ).toHaveAttribute('data-battle-action', 'primary');
      press('Agree to Computer Control for Cal');
      expect(onAway).toHaveBeenCalledTimes(1);
    });

    it('waits for the other answer, and may mark who does not give it', () => {
      show('pid_dana', battle, pausedFor('bravo-1'), {
        marked: [],
        votes: [{ slotId: 'bravo-1', by: 'pid_dana', standIn: 'computer' }],
      });
      expect(text()).toHaveTextContent('You chose the computer.');
      expect(text()).toHaveTextContent('Waiting for Bea to agree.');
      expect(overlay().queryByRole('button', { name: /Computer/ })).toBeNull();
      const check = overlay().getByRole('button', { name: 'Check on Bea' });
      expect(check.closest('[data-battle-scroll]')).toBeNull();
      expect(check.closest('[data-battle-row]')).toHaveTextContent(
        'Check on Bea?',
      );
      press('Check on Bea');
      expect(onAway).toHaveBeenCalledWith({
        kind: 'MarkAway',
        slotId: 'alpha-2',
      });
    });

    it('names each side once when one player holds both', () => {
      seats = [
        seat('alpha-1', 'Alpha', ['pid_cal', 'Cal']),
        seat('alpha-2', 'Alpha', ['pid_dana', 'Dana']),
        seat('bravo-1', 'Bravo', ['pid_cal', 'Cal']),
      ];
      show('pid_dana', battle, pausedFor('bravo-1', 'alpha-1'));
      expect(text()).toHaveTextContent('Cal (Alpha) is away');
      expect(text()).toHaveTextContent('Cal (Bravo) is away');
      for (const side of ['Alpha', 'Bravo']) {
        const seat = overlay().getByRole('region', { name: `Cal (${side})` });
        expect(seat).toContainElement(
          overlay().getByRole('button', {
            name: `Let The Computer Play For Cal (${side})`,
          }),
        );
      }
      expect(
        overlay()
          .getAllByRole('button', { name: /For Cal/ })
          .map((button) => button.getAttribute('aria-label')),
      ).toEqual([
        'Take Over For Cal (Alpha)',
        'Let The Computer Play For Cal (Alpha)',
        'Let The Computer Play For Cal (Bravo)',
      ]);
    });

    it('tells everybody else who decides', () => {
      show('pid_cal', battle, pausedFor('alpha-2'));
      expect(text()).toHaveTextContent('Dana chooses the substitute');
      expect(overlay().queryByRole('button', { name: /For Bea/ })).toBeNull();
    });

    it('lets a player without a teammate here concede, after a question', () => {
      show('pid_cal', battle, pausedFor('alpha-2'));
      expect(
        overlay().queryByRole('group', { name: 'Match Options' }),
      ).toBeNull();
      press('Pause Options');
      const options = overlay().getByRole('group', { name: 'Match Options' });
      expect(overlay().getByText(/nobody loses/i)).toAppearBefore(options);
      expect(
        within(options).getByRole('button', { name: 'Concede' }),
      ).toBeVisible();
      press('Concede');
      fireEvent.click(screen.getByTestId('concede-button-confirm'));
      expect(onSendGameIntent).toHaveBeenCalledTimes(1);
      cleanup();
      show('pid_dana', battle, pausedFor('alpha-2'));
      press('Pause Options');
      expect(overlay().getByRole('button', { name: 'Concede' })).toBeVisible();
      cleanup();
      // Bea is here and still fights.
      show('pid_dana', battle, pausedFor('bravo-1'));
      press('Pause Options');
      expect(overlay().queryByRole('button', { name: 'Concede' })).toBeNull();
      cleanup();
      // Bea may still come back.
      show('pid_dana', battle, pausedFor('alpha-2'), {
        marked: [],
        votes: [],
        reconnecting: ['pid_bea'],
      });
      expect(overlay().queryByRole('button', { name: 'Concede' })).toBeNull();
      press('Pause Options');
      expect(overlay().queryByRole('button', { name: 'Concede' })).toBeNull();
      press('Pause Options');
      expect(overlay().queryByRole('button', { name: /For Bea/ })).toBeNull();
      expect(text()).toHaveTextContent('Choose a substitute after 20 s');
    });

    it('offers a choice again that everybody made and nobody carried out', () => {
      show('pid_dana', battle, pausedFor('alpha-2'), {
        marked: [],
        votes: [{ slotId: 'alpha-2', by: 'pid_dana', standIn: 'computer' }],
      });
      press('Let The Computer Play For Bea');
      expect(onAway).toHaveBeenLastCalledWith({
        kind: 'MarkSeatAi',
        slotId: 'alpha-2',
      });
    });

    describe('with a game master who only leads', () => {
      beforeEach(() => {
        seats = [
          ...everyone.map((each) =>
            each.slotId === 'alpha-1'
              ? {
                  ...each,
                  occupant: { playerId: 'pid_eve', displayName: 'Eve' },
                }
              : each,
          ),
          {
            ...seat('spectator-1', 'Alpha', ['pid_dana', 'Dana']),
            kind: 'spectator' as const,
          },
        ];
      });

      it('lets them alone name a teammate or the computer', () => {
        show('pid_dana', battle, pausedFor('alpha-2'));
        const eve = overlay().getByRole('button', {
          name: 'Let Eve Play For Bea',
        });
        expect(eve.textContent).toBe('');
        expect(eve.closest('[data-battle-row]')).toHaveTextContent('Eve');
        press('Let Eve Play For Bea');
        expect(onAway).toHaveBeenCalledWith({
          kind: 'TakeOver',
          slotId: 'alpha-2',
          playerId: 'pid_eve',
        });
        cleanup();
        show('pid_eve', battle, pausedFor('alpha-2'));
        expect(text()).toHaveTextContent('Dana chooses the substitute');
        expect(overlay().queryByRole('button', { name: /For Bea/ })).toBeNull();
      });

      it('names them when the battle waits for them', () => {
        show('pid_cal', battle, pausedFor('spectator-1'));
        expect(text()).toHaveTextContent('Waiting for Dana (Game Master)');
      });
    });
  });

  describe('a player who is connected but does not answer', () => {
    const marked = { marked: ['pid_bea'], votes: [] };
    const asked = { marked: [], votes: [], asked: ['pid_bea'] };

    it('keeps the presence check after player actions and host tools in Match Details', () => {
      show(
        'pid_dana',
        lockMovement(lockMovement(battle, 'player-1'), 'opponent-1'),
      );
      openDetails();
      const mark = screen.getByRole('button', { name: 'Check on Bea' });
      expect(
        screen.getByRole('heading', { name: 'If a Player Stops Responding' }),
      ).toAppearBefore(mark);
      expect(screen.getByTestId('concede-button')).toAppearBefore(mark);
      expect(
        screen.getByTestId('networked-gm-rewind-preview-btn'),
      ).toAppearBefore(mark);
      expect(mark).toHaveAccessibleDescription(/30 seconds/i);
    });

    // Dana's unit is the active one.
    it('is marked in Match Details by who decides', () => {
      show('pid_bea');
      openDetails();
      fireEvent.click(screen.getByRole('button', { name: 'Check on Dana' }));
      expect(onAway).toHaveBeenCalledWith({
        kind: 'MarkAway',
        slotId: 'alpha-1',
      });
      expect(screen.queryByTestId('networked-surface-side')).toBeNull();
    });

    it('is left alone after an answer, and while nothing waits for them', () => {
      show('pid_bea', battle, null, {
        marked: [],
        votes: [],
        answered: ['pid_dana'],
      });
      openDetails();
      expect(screen.queryByRole('button', { name: /^Check on / })).toBeNull();
      cleanup();
      show('pid_dana');
      openDetails();
      expect(screen.queryByRole('button', { name: /^Check on / })).toBeNull();
    });

    it.each(['wheel', 'touchStart'] as const)('is back with a %s', (sign) => {
      show('pid_bea', battle, null, marked);
      fireEvent[sign](document.body);
      fireEvent[sign](document.body);
      expect(onAway).toHaveBeenCalledTimes(1);
    });

    it('is back when the mouse moves, not when the page moves under it', () => {
      const move = (screenX: number) => {
        const event = new MouseEvent('pointermove', { bubbles: true, screenX });
        document.body.dispatchEvent(event);
      };
      show('pid_bea', battle, null, marked);
      move(5);
      move(5);
      expect(onAway).not.toHaveBeenCalled();
      move(6);
      expect(onAway).toHaveBeenCalledWith({ kind: 'EndAway' });
    });

    it('answers Still here when opening pause options', () => {
      show('pid_bea', battle, pausedFor('bravo-1'), asked);
      const toggle = screen.getByRole('button', { name: 'Pause Options' });
      fireEvent.pointerDown(toggle);
      expect(onAway.mock.calls).toEqual([[{ kind: 'EndAway' }]]);
    });

    it('answers Still here when tabbing through the pause window', () => {
      show('pid_bea', battle, pausedFor('bravo-1'), asked);
      fireEvent.keyDown(screen.getByTestId('match-pause-overlay'), {
        key: 'Tab',
      });
      expect(onAway.mock.calls).toEqual([[{ kind: 'EndAway' }]]);
    });

    it('answers Still here only once while browsing pause options', () => {
      show('pid_bea', battle, pausedFor('bravo-1'), asked);
      fireEvent.click(screen.getByRole('button', { name: 'Pause Options' }));
      const concede = screen.getByRole('button', { name: /Concede/ });
      fireEvent.wheel(concede);
      fireEvent.touchStart(concede);
      expect(onAway.mock.calls).toEqual([[{ kind: 'EndAway' }]]);
    });

    it('can browse options after the presence check expires', () => {
      const update = show('pid_bea', battle, pausedFor('bravo-1'), asked);
      update(marked);
      fireEvent.pointerDown(
        screen.getByRole('button', { name: 'Pause Options' }),
      );
      expect(onAway).not.toHaveBeenCalled();
      fireEvent.keyDown(document.body, { key: 'a' });
      expect(onAway.mock.calls).toEqual([[{ kind: 'EndAway' }]]);
    });

    it('can reach pause options without answering the return question', () => {
      show('pid_bea', battle, pausedFor('alpha-2'), marked);
      const dialog = screen.getByTestId('match-pause-overlay');
      const toggle = within(dialog).getByRole('button', {
        name: 'Pause Options',
      });
      fireEvent.keyDown(dialog, { key: 'Tab' });
      fireEvent.keyDown(dialog, { key: 'Shift', shiftKey: true });
      fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
      for (const key of ['Control', 'Alt', 'Meta']) {
        fireEvent.keyDown(dialog, { key });
      }
      fireEvent.pointerDown(toggle);
      fireEvent.keyDown(toggle, { key: 'Enter' });
      fireEvent.click(toggle);
      const concede = within(dialog).getByRole('button', { name: /Concede/ });
      fireEvent.touchStart(concede);
      fireEvent.wheel(concede);
      fireEvent.keyDown(concede, { key: 'Escape' });
      expect(toggle).toHaveFocus();
      expect(onAway).not.toHaveBeenCalled();
      fireEvent.pointerDown(document.body);
      expect(onAway).toHaveBeenCalledTimes(1);
      expect(onAway).toHaveBeenCalledWith({ kind: 'EndAway' });
    });

    it('is back with one press, or with anything they do', () => {
      show('pid_bea', battle, pausedFor('alpha-2'), marked);
      expect(screen.getByTestId('match-pause-overlay')).toHaveTextContent(
        'You’re away',
      );
      expect(screen.getByTestId('match-pause-overlay')).not.toHaveTextContent(
        'Waiting for',
      );
      expect(
        within(screen.getByTestId('match-pause-overlay')).getByRole('button', {
          name: 'I Am Back',
        }),
      ).toBeVisible();
      fireEvent.pointerDown(document.body);
      expect(onAway).toHaveBeenCalledWith({ kind: 'EndAway' });
    });

    it('reads it on the board while somebody plays for them', () => {
      show('pid_bea', battle, null, marked);
      expect(screen.getByText('You’re away')).toBeVisible();
      expect(screen.getByTestId('networked-map-viewport')).toHaveAttribute(
        'data-presence-response',
      );
      fireEvent.click(screen.getByRole('button', { name: 'I Am Back' }));
      expect(onAway).toHaveBeenCalledWith({ kind: 'EndAway' });
    });

    it.each([
      ['while the battle runs', null],
      ['while it waits for somebody else', pausedFor('bravo-1')],
    ])('is asked first, and everybody sees it, %s', (_when, paused) => {
      show('pid_bea', battle, paused, asked);
      expect(
        screen.getByText('Still here? Marked away after 30 s without a reply.'),
      ).toBeVisible();
      expect(
        screen.getByText(/Still here\? Marked away/).textContent,
      ).toContain('30\u00a0s');
      const here = screen.getByRole('button', { name: 'I Am Here' });
      expect(here).toBeVisible();
      if (paused) {
        expect(screen.getByTestId('networked-map-viewport')).toHaveAttribute(
          'inert',
        );
        expect(screen.getByTestId('match-pause-overlay')).toContainElement(
          here,
        );
      } else {
        expectAboveMap(here);
        expect(screen.getByTestId('networked-map-viewport')).toHaveAttribute(
          'data-presence-response',
        );
      }
      fireEvent.keyDown(document.body, { key: 'a' });
      expect(onAway).toHaveBeenCalledWith({ kind: 'EndAway' });
      cleanup();
      show('pid_dana', battle, paused, asked);
      expect(screen.getByTestId('networked-map-viewport')).not.toHaveAttribute(
        'data-presence-response',
      );
      expect(
        screen.getByText(/^Bea will be marked away after 30 s without a reply/),
      ).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Check on Bea' })).toBeNull();
    });

    it('is asked about in the open, by all who have to agree', () => {
      const asked = {
        marked: [],
        votes: [{ slotId: 'bravo-1', by: 'pid_dana', standIn: null }],
      };
      let calsTurn = battle;
      while (getActivePhaseUnitId(calsTurn) !== 'opponent-1')
        calsTurn = lockMovement(calsTurn, getActivePhaseUnitId(calsTurn)!);
      show('pid_bea', calsTurn, null, asked);
      expect(screen.getByText('Dana asked to mark Cal as away.')).toBeVisible();
      fireEvent.click(
        screen.getAllByRole('button', { name: 'Check on Cal' })[0],
      );
      expect(onAway).toHaveBeenCalledWith({
        kind: 'MarkAway',
        slotId: 'bravo-1',
      });
      cleanup();
      show('pid_cal', calsTurn, null, asked);
      expect(screen.getByText('Dana asked to mark you as away.')).toBeVisible();
    });
  });
});
