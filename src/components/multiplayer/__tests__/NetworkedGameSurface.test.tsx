import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import type { IClientLifecycleState } from '@/lib/multiplayer/client';

/**
 * NetworkedGameSurface component tests.
 *
 * Covers the delta-spec scenarios the surface owns:
 *   - loading state until the mirror is built (task 3.3)
 *   - turn-ownership gate enables/disables controls (task 4.3)
 *   - rejected-intent toast surfaces without breaking the surface (2.4)
 *   - fog-on rendering never crashes (task 5.3)
 *   - pause overlay / resume / terminal panel (task 6.4)
 */
import '@testing-library/jest-dom';
import type { ICommandCommitResult } from '@/types/command-screen';
import type {
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { axe } from '@/__tests__/helpers/axe';
import {
  IntentNoticeKind,
  type IMatchPausedInfo,
  type IMultiplayerError,
} from '@/hooks/useMultiplayerSession';
import { buildPlayerSafeCommandResultEvent } from '@/lib/command-screen';
import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { modeAvailability } from '@/lib/multiplayer/modeAvailability';
import {
  GamePhase,
  GameSide,
  GameStatus,
} from '@/types/gameplay/GameSessionInterfaces';
import {
  createAttackResolvedEvent,
  createGameEndedEvent,
  createPhaseChangedEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { chooseFirstMover } from '@/utils/gameplay/turnSequence';

import { NetworkedGameSurface } from '../NetworkedGameSurface';
import { useNativeDialogStub } from './nativeDialog.test-support';

// =============================================================================
// Fixtures
// =============================================================================

function buildAuthoritativeSession(): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 4,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      {
        id: 'player-1',
        name: 'Atlas',
        side: GameSide.Player,
        unitRef: 'atlas-as7-d',
        pilotRef: 'pilot-1',
        gunnery: 4,
        piloting: 5,
      },
      {
        id: 'opponent-1',
        name: 'Marauder',
        side: GameSide.Opponent,
        unitRef: 'marauder-mad-3r',
        pilotRef: 'pilot-2',
        gunnery: 4,
        piloting: 5,
      },
    ],
    { id: 'match-fixture', createdAt: '2026-05-19T00:00:00.000Z' },
  );
  session = startGame(session, GameSide.Player);
  // Pin `movesFirst` so the fixture is deterministic — `firstMover`
  // drives the turn-ownership gate and a random roll would flake it.
  session = rollInitiative(session, GameSide.Player);
  session = advancePhase(session); // → Movement
  return session;
}

function buildServerPhaseSession(sequencedTurns = false): IGameSession {
  return startGame(
    createGameSession(
      {
        mapRadius: 4,
        turnLimit: 0,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [
        {
          id: 'player-1',
          name: 'Atlas',
          side: GameSide.Player,
          unitRef: 'atlas-as7-d',
          pilotRef: 'pilot-1',
          gunnery: 4,
          piloting: 5,
        },
        {
          id: 'opponent-1',
          name: 'Marauder',
          side: GameSide.Opponent,
          unitRef: 'marauder-mad-3r',
          pilotRef: 'pilot-2',
          gunnery: 4,
          piloting: 5,
        },
      ],
      {
        sequencedTurns,
        id: 'match-fixture',
        createdAt: '2026-05-19T00:00:00.000Z',
      },
    ),
    GameSide.Player,
  );
}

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

interface IRenderOptions {
  readonly fitViewport?: boolean;
  readonly session?: IGameSession | null;
  readonly events?: readonly IGameEvent[];
  readonly playerId?: string;
  readonly status?: 'connecting' | 'ready' | 'paused' | 'closed' | 'error';
  readonly intentError?: IMultiplayerError | null;
  readonly pausedInfo?: IMatchPausedInfo | null;
  readonly closedInfo?: { code?: string; reason?: string } | null;
  readonly onSendGameIntent?: jest.Mock;
  readonly hostPlayerId?: string | null;
  readonly clientLifecycle?: IClientLifecycleState;
}

function renderSurface(opts: IRenderOptions = {}) {
  const authoritative = buildAuthoritativeSession();
  const session =
    opts.session === undefined
      ? buildMirrorSession(authoritative.events)
      : opts.session;
  const onSendGameIntent = opts.onSendGameIntent ?? jest.fn(() => true);
  const onClearIntentError = jest.fn();
  const surface = (next: IRenderOptions) => (
    <NetworkedGameSurface
      fitViewport={opts.fitViewport}
      mirrorSession={session}
      mirrorEvents={opts.events ?? authoritative.events}
      seats={SEATS}
      playerId={opts.playerId ?? 'pid_host'}
      hostPlayerId={opts.hostPlayerId ?? 'pid_host'}
      status={next.status ?? 'ready'}
      pausedInfo={next.pausedInfo ?? null}
      closedInfo={opts.closedInfo ?? null}
      intentError={opts.intentError ?? null}
      onClearIntentError={onClearIntentError}
      onSendGameIntent={onSendGameIntent}
      clientLifecycle={opts.clientLifecycle}
    />
  );
  const view = render(surface(opts));
  return {
    onSendGameIntent,
    onClearIntentError,
    update: (next: IRenderOptions) => view.rerender(surface(next)),
  };
}

function makePublicGmCommandResultEvent(sequence: number): IGameEvent {
  const result: ICommandCommitResult<
    { summary: string; changedStateRefs: readonly string[] },
    { reason: string; hiddenNotes: string }
  > = {
    commandId: 'gm.tactical.correct-damage',
    previewId: 'preview-damage',
    domain: 'combat',
    status: 'committed',
    authority: 'host-gm',
    subjectRefs: [{ id: 'player-1', type: 'unit', label: 'Atlas' }],
    publicEffect: {
      summary: 'Atlas armor corrected by the host GM.',
      changedStateRefs: ['unit:player-1:armor'],
    },
    privateMetadata: {
      reason: 'Hidden GM adjudication reason.',
      hiddenNotes: 'Secret objective branch remains private.',
    },
    diagnosticEvent: 'command_gm_intervention_committed',
    committedAt: '2026-06-30T12:00:00.000Z',
  };

  return buildPlayerSafeCommandResultEvent({
    gameId: 'match-fixture',
    sequence,
    turn: 3,
    phase: GamePhase.Movement,
    actorId: 'pid_host',
    source: 'host-gm-intervention',
    result,
    timestamp: '2026-06-30T12:00:01.000Z',
  });
}

// =============================================================================
// Loading state — task 3.3
// =============================================================================

describe('NetworkedGameSurface — loading', () => {
  it('shows the loading state until the mirror is built', () => {
    renderSurface({ session: null, events: [] });
    expect(screen.getByTestId('networked-game-loading')).toBeInTheDocument();
    expect(
      screen.queryByTestId('networked-game-surface'),
    ).not.toBeInTheDocument();
  });
});

// =============================================================================
// Turn-ownership gate — task 4.3
// =============================================================================

describe('NetworkedGameSurface — turn-ownership gate', () => {
  it('enables intent controls on the local side movement phase', () => {
    // firstMover defaults to Player; Alpha seat → GameSide.Player.
    renderSurface({ playerId: 'pid_host' });
    expect(screen.getByTestId('advance-phase-button')).not.toBeDisabled();
    expect(
      screen.queryByTestId('waiting-for-opponent'),
    ).not.toBeInTheDocument();
  });

  it('shows the waiting indicator during the opponent turn', () => {
    // pid_guest occupies Bravo → GameSide.Opponent; firstMover is
    // Player so it is NOT the guest's turn.
    renderSurface({ playerId: 'pid_guest' });
    expect(screen.getByTestId('waiting-for-opponent')).toBeInTheDocument();
  });

  it('allows a seated player to advance a server-owned phase', () => {
    const authoritative = buildServerPhaseSession();
    const onSendGameIntent = jest.fn(() => true);
    renderSurface({
      session: buildMirrorSession(authoritative.events),
      events: authoritative.events,
      playerId: 'pid_host',
      onSendGameIntent,
    });

    expect(
      screen.queryByTestId('waiting-for-opponent'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('advance-phase-button')).not.toBeDisabled();

    fireEvent.click(screen.getByTestId('advance-phase-button'));
    expect(onSendGameIntent).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'endPhase' }),
    );
  });
});

// =============================================================================
// Command authority projection
// =============================================================================

describe('NetworkedGameSurface — command authority projection', () => {
  it('shows host GM authority controls for the match host', () => {
    renderSurface({ playerId: 'pid_host', hostPlayerId: 'pid_host' });

    expect(
      screen.getByTestId('network-command-authority-summary'),
    ).toHaveTextContent('Host tactical authority');
    expect(
      screen.getByTestId('network-command-authority-private'),
    ).toHaveTextContent('GM-private');
    expect(
      screen.getByTestId('networked-gm-rewind-controls'),
    ).toBeInTheDocument();
  });

  it('shows guest validated intent authority without GM controls', () => {
    renderSurface({
      playerId: 'pid_guest',
      hostPlayerId: 'pid_host',
    });

    expect(
      screen.getByTestId('network-command-authority-summary'),
    ).toHaveTextContent('Guest public mirror');
    expect(
      screen.getByTestId('network-command-authority-public-only'),
    ).toHaveTextContent('Public results');
    expect(
      screen.queryByTestId('networked-gm-rewind-controls'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('GM-private')).not.toBeInTheDocument();
  });

  it('renders replayed GM correction results without private metadata', () => {
    const authoritative = buildAuthoritativeSession();
    const commandResult = makePublicGmCommandResultEvent(
      authoritative.events.length,
    );
    const events = authoritative.events.concat([commandResult]);

    renderSurface({
      session: buildMirrorSession(events),
      events,
      playerId: 'pid_guest',
      hostPlayerId: 'pid_host',
    });

    expect(screen.getByTestId('network-command-result-feed')).toHaveTextContent(
      'Atlas armor corrected by the host GM.',
    );
    expect(
      screen.getByTestId('network-command-result-feed'),
    ).not.toHaveTextContent('Hidden GM adjudication');
    expect(screen.queryByText(/Secret objective/)).not.toBeInTheDocument();
  });
});

// =============================================================================
// Rejected intent — task 2.4 / scenario "Rejected intent surfaces"
// =============================================================================

describe('NetworkedGameSurface — rejected intent', () => {
  it.each([
    [
      IntentNoticeKind.LastOrderAccepted,
      'Earlier order accepted. Move (1 of 2)',
    ],
    [
      IntentNoticeKind.LastOrderUndone,
      'Your order no longer counts: Move (1 of 2). The battle went back to an earlier point.',
    ],
  ] as const)(
    'keeps the recovered %s receipt distinct from the match result',
    (kind, message) => {
      const game = buildServerPhaseSession(true);
      const events = [
        ...game.events,
        createGameEndedEvent(
          game.id,
          game.events.at(-1)!.sequence + 1,
          5,
          GamePhase.Movement,
          'draw',
          'turn_limit',
        ),
      ];
      const { onClearIntentError } = renderSurface({
        fitViewport: true,
        session: buildMirrorSession(events),
        events,
        intentError: { kind, order: 'Move (1 of 2)' },
      });
      expect(screen.getByTestId('match-result')).toHaveTextContent(
        'Turn limit reached',
      );
      const notice = screen.getByTestId('intent-notice-toast');
      expect(notice.textContent).toBe(message);
      expect(onClearIntentError).not.toHaveBeenCalled();
      fireEvent.click(
        within(notice).getByRole('button', { name: 'Dismiss notice' }),
      );
      expect(onClearIntentError).toHaveBeenCalledTimes(1);
    },
  );

  it('announces orders cleared by a rewind as a notice on the board', () => {
    renderSurface({
      intentError: {
        kind: IntentNoticeKind.PendingOrdersCleared,
        reason: 'Pending orders cleared',
      },
    });
    const notice = screen.getByTestId('intent-notice-toast');
    expect(notice).toHaveAttribute('role', 'status');
    expect(notice).toHaveTextContent(/^Pending orders cleared$/);
  });
});

// =============================================================================
// Fog rendering — task 5.3
// =============================================================================

describe('NetworkedGameSurface — fog rendering', () => {
  it('renders coherently when mid-stream events are omitted (fog gap)', () => {
    const authoritative = buildAuthoritativeSession();
    // Drop every event after the seed — simulates a heavily fog-
    // redacted stream. The surface must still render the seed roster.
    const seedOnly = authoritative.events.slice(0, 1);
    expect(() =>
      renderSurface({
        session: buildMirrorSession(seedOnly),
        events: seedOnly,
      }),
    ).not.toThrow();
    expect(screen.getByTestId('networked-game-surface')).toBeInTheDocument();
  });
});

// =============================================================================
// Lifecycle — task 6.4
// =============================================================================

describe('NetworkedGameSurface — lifecycle', () => {
  it.each([
    ['gm-absent', 'Waiting for the GM to return.'],
    [
      'opponent-fault',
      'The server opponent hit an error; rejoining the match retries it.',
    ],
  ] as const)(
    'names the %s pause in one sentence without a countdown',
    (reason, message) => {
      renderSurface({
        status: 'paused',
        pausedInfo: {
          reason,
          pendingSlots: [],
          graceRemainingMs: 0,
          pendingExpiresAtMs: null,
        },
      });
      const overlay = screen.getByTestId('match-pause-overlay');
      expect(screen.getByTestId('match-pause-reason')).toHaveTextContent(
        message,
      );
      expect(overlay).not.toHaveTextContent(/reconnect\./);
      expect(overlay).not.toHaveTextContent(/forfeit/i);
      expect(
        screen.queryByTestId('match-pause-countdown'),
      ).not.toBeInTheDocument();
      expect(screen.getByTestId('advance-phase-button')).toBeDisabled();
    },
  );

  it('shows the GM wait and the pending seat countdown together', () => {
    renderSurface({
      status: 'paused',
      pausedInfo: {
        reason: 'gm-absent',
        pendingSlots: ['bravo-1'],
        graceRemainingMs: 30_000,
        pendingExpiresAtMs: null,
      },
    });
    const overlay = screen.getByTestId('match-pause-overlay');
    expect(overlay).toHaveTextContent('Waiting for the GM to return.');
    expect(overlay).toHaveTextContent('Waiting for Guest to come back.');
    expect(screen.getByTestId('match-pause-countdown')).toHaveTextContent(
      '30s',
    );
  });

  it('clears the pause overlay when status returns to ready', () => {
    const { update } = renderSurface({
      status: 'paused',
      pausedInfo: {
        reason: 'peer-pending',
        pendingSlots: ['bravo-1'],
        graceRemainingMs: 30_000,
        pendingExpiresAtMs: null,
      },
    });
    expect(screen.getByTestId('match-pause-overlay')).toBeInTheDocument();
    update({ status: 'ready', pausedInfo: null });
    expect(screen.queryByTestId('match-pause-overlay')).not.toBeInTheDocument();
  });

  it.each([
    ['pid_host', 'Host', 'GM-private'],
    ['pid_guest', 'Guest player', 'Public results'],
  ])(
    'shows %s their final access without live order instructions',
    (playerId, role, access) => {
      const game = buildServerPhaseSession(true);
      const events = [
        ...game.events,
        createGameEndedEvent(
          game.id,
          game.events.at(-1)!.sequence + 1,
          1,
          GamePhase.Initiative,
          GameSide.Player,
          'concede',
        ),
      ];
      renderSurface({
        fitViewport: true,
        playerId,
        session: buildMirrorSession(events),
        events,
      });
      fireEvent.click(screen.getByTestId('compact-menu'));
      fireEvent.click(screen.getByRole('button', { name: 'Match Details' }));
      const details = within(screen.getByTestId('networked-surface-side'));
      const authority = details.getByRole('group', {
        name: 'Command authority',
      });
      expect(authority).toHaveTextContent(role);
      expect(authority).toHaveTextContent(access);
      expect(authority).toHaveTextContent('Battle complete');
      expect(authority).not.toHaveTextContent(/orders|validated intent/i);
      expect(details.queryByText('Tactical match is up to date.')).toBeNull();
    },
  );

  it.each(['ready', 'closed'] as const)(
    'keeps the last delivered volley readable on a completed %s match',
    (status) => {
      const game = buildServerPhaseSession(true);
      let sequence = game.events.at(-1)!.sequence + 1;
      const turn = game.currentState.turn;
      const events = [
        ...game.events,
        createPhaseChangedEvent(
          game.id,
          sequence++,
          turn,
          GamePhase.Initiative,
          GamePhase.Movement,
        ),
        createPhaseChangedEvent(
          game.id,
          sequence++,
          turn,
          GamePhase.Movement,
          GamePhase.WeaponAttack,
        ),
        createAttackResolvedEvent(
          game.id,
          sequence++,
          turn,
          'opponent-1',
          'player-1',
          'PPC',
          4,
          7,
          false,
        ),
        createAttackResolvedEvent(
          game.id,
          sequence++,
          turn,
          'player-1',
          'opponent-1',
          'AC/20',
          10,
          6,
          true,
          'center_torso',
          20,
        ),
        createGameEndedEvent(
          game.id,
          sequence++,
          turn,
          GamePhase.WeaponAttack,
          GameSide.Player,
          'destruction',
        ),
      ];
      const session = buildMirrorSession(events);
      expect(session?.currentState.status).toBe(GameStatus.Completed);
      const { onSendGameIntent } = renderSurface({
        fitViewport: true,
        session,
        events,
        status,
        closedInfo: status === 'closed' ? { reason: 'Match closed' } : null,
      });
      if (status !== 'closed') {
        const banner = screen.getByTestId('compact-status');
        expect(banner).toHaveAccessibleDescription('Battle complete.');
        expect(banner).toHaveTextContent(/Round 1/);
        // The phase names the winner. The card gives this seat's outcome and why.
        const result = screen.getByTestId('match-result');
        expect(result).toHaveTextContent(/VICTORY.*Last side standing/);
        expect(result).not.toHaveTextContent(/Alpha wins/i);
        expect(
          within(result).getByRole('link', { name: 'Watch Replay' }),
        ).toBeVisible();
        expect(screen.getByTestId('phase-name')).toHaveTextContent(
          /^Alpha wins$/,
        );
        expect(banner).not.toHaveTextContent(/Shooting|Melee|left/i);
        for (const id of [
          'compact-orders',
          'compact-pass',
          'sp-advance-phase-button',
          'weapon-wheel-grip',
        ])
          expect(screen.queryByTestId(id)).toBeNull();
        fireEvent.click(screen.getByTestId('compact-menu'));
        fireEvent.click(screen.getByRole('button', { name: 'Match Details' }));
        expect(screen.getByTestId('networked-surface-side')).toBeVisible();
        expect(screen.queryByTestId('concede-button')).toBeNull();
        expect(screen.queryByTestId('eject-button')).toBeNull();
        fireEvent.click(screen.getByTestId('compact-panel-close'));
        fireEvent.click(screen.getByRole('button', { name: 'Review 2 shots' }));
      }
      const review = screen.getByRole('region', { name: 'Shooting Results' });
      expect(review).toHaveTextContent(
        /1 of 2.*PPC missed.*rolled 4, needed 7\+/i,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Next Shot' }));
      expect(review).toHaveTextContent(
        /2 of 2.*AC\/20 hit.*rolled 10, needed 6\+.*20 damage/i,
      );
      expect(screen.getByRole('button', { name: 'Next Shot' })).toBeDisabled();
      expect(onSendGameIntent).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['pid_host', 'DEFEAT', 'You conceded'],
    ['pid_guest', 'VICTORY', 'Opponent conceded'],
  ])(
    'tells %s who won and why when the battle has ended, with its replay',
    (playerId, result, reason) => {
      const game = buildServerPhaseSession(true);
      const events = [
        ...game.events,
        createGameEndedEvent(
          game.id,
          game.events.at(-1)!.sequence + 1,
          5,
          GamePhase.Movement,
          GameSide.Opponent,
          'concede',
        ),
      ];
      renderSurface({
        fitViewport: true,
        playerId,
        session: buildMirrorSession(events),
        events,
        status: 'closed',
        closedInfo: { reason: 'Match closed' },
      });
      const panel = screen.getByTestId('match-closed-panel');
      expect(within(panel).getByRole('heading')).toHaveTextContent(result);
      expect(panel).toHaveTextContent('Bravo Wins');
      expect(within(panel).getByText(/Turn \d+/)).toBeVisible();
      expect(panel).toHaveTextContent(reason);
      expect(panel).not.toHaveTextContent('Match closed');
      expect(
        within(panel).getByRole('link', { name: 'Watch Replay' }),
      ).toHaveAttribute('href', `/replay-library?replay=${game.id}`);
    },
  );

  it('renders the terminal panel with a hub link on Close', () => {
    renderSurface({
      status: 'closed',
      closedInfo: { reason: 'Match closed' },
    });
    expect(screen.getByTestId('match-closed-panel')).toBeInTheDocument();
    const link = screen.getByTestId('match-closed-hub-link');
    expect(link).toHaveAttribute('href', '/multiplayer');
  });
});

// =============================================================================
// Intent emission — scenario "Player action becomes an intent"
// =============================================================================

describe('NetworkedGameSurface — intent emission', () => {
  useNativeDialogStub();

  it('forwards an advance-phase intent through onSendGameIntent', () => {
    const onSendGameIntent = jest.fn(() => true);
    renderSurface({ playerId: 'pid_host', onSendGameIntent });
    fireEvent.click(screen.getByTestId('advance-phase-button'));
    expect(onSendGameIntent).toHaveBeenCalledTimes(1);
    expect(onSendGameIntent).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'endPhase' }),
    );
  });

  it('forwards a confirmed concede intent even during the opponent turn', () => {
    const onSendGameIntent = jest.fn(() => true);
    renderSurface({ playerId: 'pid_guest', onSendGameIntent });
    fireEvent.click(screen.getByTestId('concede-button'));
    expect(onSendGameIntent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('concede-button-confirm'));
    expect(onSendGameIntent).toHaveBeenCalledTimes(1);
    expect(onSendGameIntent).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'concede' }),
    );
  });
});

describe('hosted board availability', () => {
  afterEach(() => jest.restoreAllMocks());
  it.each(['preview', 'available'] as const)(
    'discloses the %s board',
    (status) => {
      jest.replaceProperty(modeAvailability.hosted, 'status', status);
      renderSurface();
      if (status === 'available')
        expect(
          screen.queryByText(modeAvailability.hosted.sentence),
        ).not.toBeInTheDocument();
      else
        expect(
          screen.getByText(modeAvailability.hosted.sentence),
        ).toBeVisible();
    },
  );
});

it('keeps the standalone hosted board notice accessible', async () => {
  renderSurface();
  // This component fixture has no Layout landmark; full-page entry scans
  // keep the region and landmark rules enabled.
  expect(
    (await axe(document.body, { rules: { region: { enabled: false } } }))
      .violations,
  ).toEqual([]);
});

describe('hosted alternating turns', () => {
  function pending() {
    const dice = [6, 6, 1, 1];
    return rollInitiative(
      buildServerPhaseSession(true),
      undefined,
      () => dice.shift()!,
    );
  }
  function display({ events }: IGameSession, options: IRenderOptions = {}) {
    const session = buildMirrorSession(events);
    expect(session?.currentState.sequencedTurns).toBe(true);
    return renderSurface({ events, session, ...options }).onSendGameIntent;
  }
  it('shows the roll and sends only the chosen order without advancing the mirror', () => {
    const rolled = pending();
    const send = display(rolled);
    expect(screen.getByLabelText('Initiative order')).toHaveTextContent(
      /Allied 12.*Enemy 2/,
    );
    expect(screen.queryByTestId('advance-phase-button')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Let the enemy go first' }),
    );
    expect(send).toHaveBeenCalledTimes(1);
    expect(toServerIntent(send.mock.calls[0][0])).toEqual({
      kind: 'AdvancePhase',
      firstMover: GameSide.Opponent,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Go first' }));
    expect(toServerIntent(send.mock.calls[1][0])).toEqual({
      kind: 'AdvancePhase',
      firstMover: GameSide.Player,
    });
    expect(screen.getByLabelText('Initiative order')).toBeInTheDocument();
    expect(rolled.currentState.firstMover).toBeUndefined();
    expect(
      toServerIntent({
        ...send.mock.calls[0][0],
        payload: { firstMover: 'both' },
      }),
    ).toBeNull();
  });
  it('never offers the decision to the losing seat', () => {
    const send = display(pending(), { playerId: 'pid_guest' });
    expect(screen.queryByRole('button', { name: 'Go first' })).toBeNull();
    expect(screen.getByTestId('waiting-for-opponent')).toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();
  });
  it('honors a pause even while choosing the order', () => {
    const send = display(pending(), { status: 'paused' });
    const choose = screen.getByRole('button', { name: 'Go first' });
    expect(choose).toBeDisabled();
    fireEvent.click(choose);
    expect(send).not.toHaveBeenCalled();
  });
  it('passes the active unit only without relying on a token click', () => {
    const session = advancePhase(
      chooseFirstMover(pending(), GameSide.Player, GameSide.Player),
    );
    const send = display(session);
    expect(screen.queryByTestId('advance-phase-button')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Pass Activation' }));
    expect(toServerIntent(send.mock.calls[0][0])).toEqual({
      kind: 'Pass',
      unitId: 'player-1',
    });
    expect(
      toServerIntent({ ...send.mock.calls[0][0], payload: { unitId: '' } }),
    ).toBeNull();
    expect(
      screen.getByRole('combobox', { name: 'Movement mode' }),
    ).toBeInTheDocument();
  });
});
