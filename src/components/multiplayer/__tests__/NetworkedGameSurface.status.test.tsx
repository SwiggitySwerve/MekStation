/**
 * What the battle screen says about the connection and a pause.
 *
 * A healthy live match shows no band over the board: the posture stays in a
 * polite live region for screen readers and its sentence is in Match Details.
 * Every posture that stops orders (reconnecting, recovering, catching up,
 * blocked, rebuilding) and a server pause stay visible on the board, with the
 * orders disabled and described. A command awaiting the server also stays
 * visible.
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type {
  IMatchPausedInfo,
  IMultiplayerError,
} from '@/hooks/useMultiplayerSession';
import type { IClientLifecycleState } from '@/lib/multiplayer/client';
import type { TacticalLifecycleProjectionSignal } from '@/lib/multiplayer/tacticalLifecycleState';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { sequencedMovement } from '@/components/gameplay/turnSequence/__tests__/turnWindow.test-helpers';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { createPlayerDeviceChangedEvent } from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';

jest.mock('@/components/gameplay/HexMapDisplay/HexMapDisplay', () => ({
  HexMapDisplay: (props: { readonly overlayChildren?: React.ReactNode }) => (
    <div data-testid="hex-map-stub">{props.overlayChildren}</div>
  ),
}));

import { NetworkedGameSurface } from '../NetworkedGameSurface';
import { openMatchDetails } from './matchDetails.test-support';

const LIVE: IClientLifecycleState = {
  blockedBySequenceCollision: false,
  pendingIntentCount: 0,
  ready: true,
  reconnectScheduled: false,
  recoveringFromGap: false,
};

const LIVE_MESSAGE = 'Connected';
const PAUSED_HINT = 'Orders are paused until this clears.';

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

/** Movement phase with the local Player side to move. */
function movementSession(): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 6,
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
    { id: 'hud-status-fixture', createdAt: '2026-05-19T00:00:00.000Z' },
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player);
  return advancePhase(session);
}

interface IRenderOptions {
  readonly clientLifecycle?: IClientLifecycleState;
  readonly projectionSignal?: TacticalLifecycleProjectionSignal | null;
  readonly status?: 'ready' | 'paused' | 'error' | 'connecting';
  readonly pausedInfo?: IMatchPausedInfo | null;
  readonly intentError?: IMultiplayerError | null;
}

function hud(opts: IRenderOptions, authoritative: IGameSession) {
  return (
    <NetworkedGameSurface
      fitViewport
      mirrorSession={buildMirrorSession(authoritative.events)}
      mirrorEvents={authoritative.events}
      seats={SEATS}
      playerId="pid_host"
      status={opts.status ?? 'ready'}
      pausedInfo={opts.pausedInfo ?? null}
      closedInfo={null}
      intentError={opts.intentError ?? null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={jest.fn(() => true)}
      clientLifecycle={opts.clientLifecycle ?? LIVE}
      projectionSignal={opts.projectionSignal ?? null}
    />
  );
}

function renderHud(opts: IRenderOptions = {}) {
  return render(hud(opts, movementSession()));
}

const serverPause: IRenderOptions = {
  status: 'paused',
  pausedInfo: {
    reason: 'peer-pending',
    pendingSlots: ['bravo-1'],
    graceRemainingMs: 30_000,
    pendingExpiresAtMs: null,
  },
};

/**
 * jsdom applies no stylesheet, so `sr-only` never fails `toBeVisible`.
 * Visual hiding is read from the utility class or a `hidden` ancestor.
 */
function isVisuallyHidden(element: HTMLElement): boolean {
  return (
    element.closest('.sr-only') !== null || element.closest('[hidden]') !== null
  );
}

/** Ends the phase from the board, in a match without alternating turns. */
const endPhase = () => screen.getByRole('button', { name: 'Lock Movement' });

function status(): HTMLElement {
  return screen.getByTestId('tactical-lifecycle-state');
}

function describedBy(control: HTMLElement): string | null {
  const id = control.getAttribute('aria-describedby');
  return id === null
    ? null
    : (document.getElementById(id)?.textContent ?? null);
}

const DEVICE_CHANGE = 'Bea switched devices. They kept their seat';
const DEVICE_NOTICE = `${DEVICE_CHANGE}.`;

it('leaves the switch in the log and keeps the live error visible', () => {
  const session = movementSession();
  render(
    hud(
      { intentError: { code: 'INVALID_INTENT', reason: 'wrong phase' } },
      {
        ...session,
        events: [
          ...session.events,
          createPlayerDeviceChangedEvent(session, 'Bea'),
        ],
      },
    ),
  );
  fireEvent.click(screen.getByTestId('event-log-toggle'));
  expect(screen.getByTestId('event-log-content')).toHaveTextContent(
    DEVICE_CHANGE,
  );
  expect(screen.queryByText(DEVICE_NOTICE)).toBeNull();
  expect(screen.getByRole('alert')).toHaveTextContent('wrong phase');
  fireEvent.click(screen.getByTestId('event-log-close'));
  expect(screen.getByText(DEVICE_NOTICE)).not.toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('wrong phase');
  fireEvent.click(
    screen.getByRole('button', { name: 'Show 1 unread message' }),
  );
  expect(screen.getByText(DEVICE_NOTICE)).toBeVisible();
  expect(
    screen.getByRole('alert').closest('[data-battle-window]'),
  ).toHaveAttribute('data-battle-window', 'orders');
});

it.each([false, true])(
  'keeps device news in messages or directly on the pause screen (%s)',
  (paused) => {
    const session = movementSession();
    const note = createPlayerDeviceChangedEvent(session, 'Bea');
    render(
      hud(paused ? serverPause : {}, {
        ...session,
        events: [...session.events, note],
      }),
    );
    if (!paused) {
      expect(screen.getByText(DEVICE_NOTICE)).not.toBeVisible();
      fireEvent.click(
        screen.getByRole('button', { name: /Show 1 unread message/ }),
      );
    }
    const text = screen.getByText(DEVICE_NOTICE);
    expect(isVisuallyHidden(text)).toBe(false);
    expect(text.closest('[inert]')).toBeNull();
    expect(text.closest('[role="status"]')).not.toBeNull();
  },
);

describe('battle status — healthy live match', () => {
  it('shows the connection in the live region and Match Details', () => {
    renderHud();

    const region = status();
    expect(region).toHaveAttribute('role', 'status');
    expect(region).toHaveAttribute('data-state', 'live');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toHaveTextContent(LIVE_MESSAGE);
    expect(isVisuallyHidden(region)).toBe(true);
    expect(screen.queryByText(PAUSED_HINT)).toBeNull();

    expect(endPhase()).toBeEnabled();
    expect(screen.queryByTestId('match-pause-overlay')).toBeNull();

    // A sighted player can check the connection in Match Details.
    const said = within(openMatchDetails()).getByText(LIVE_MESSAGE);
    expect(isVisuallyHidden(said)).toBe(false);
  });

  it('still shows a server error on the board while live', () => {
    renderHud({
      intentError: { code: 'INVALID_INTENT', reason: 'wrong phase' },
    });

    const toast = screen.getByRole('alert');
    expect(toast).toHaveTextContent('wrong phase');
    expect(isVisuallyHidden(toast)).toBe(false);
    expect(isVisuallyHidden(status())).toBe(true);
  });
});

describe('battle status — warnings stay on the board', () => {
  it.each<
    [
      string,
      string,
      Pick<IRenderOptions, 'clientLifecycle' | 'projectionSignal'>,
      string,
    ]
  >([
    [
      'reconnecting',
      'a scheduled reconnect',
      { clientLifecycle: { ...LIVE, reconnectScheduled: true } },
      'Reconnecting to the tactical match…',
    ],
    [
      'syncing',
      'gap recovery',
      { clientLifecycle: { ...LIVE, recoveringFromGap: true } },
      'Recovering the tactical match stream…',
    ],
    [
      'behind',
      'a client not yet ready',
      { clientLifecycle: { ...LIVE, ready: false } },
      'Catching up on tactical match updates…',
    ],
    [
      'blocked',
      'a sequence collision',
      { clientLifecycle: { ...LIVE, blockedBySequenceCollision: true } },
      'Tactical updates stopped because the match stream conflicted.',
    ],
    [
      'rebuilding',
      'a projection rebuild refusal',
      { projectionSignal: 'PROJECTION_REBUILDING' },
      'Rebuilding the tactical projection from authoritative history…',
    ],
  ])(
    'shows %s (%s) on the board and guards orders',
    (state, _why, props, message) => {
      renderHud(props);

      const region = status();
      expect(region).toHaveAttribute('data-state', state);
      expect(region).toHaveAttribute('role', 'status');
      expect(region).toHaveTextContent(message);
      expect(region).toHaveTextContent(PAUSED_HINT);
      expect(isVisuallyHidden(region)).toBe(false);

      const advance = endPhase();
      expect(advance).toBeDisabled();
      expect(describedBy(advance)).toBeTruthy();
      // Shown once on the board, not repeated in Match Details, which stays
      // closed while the stream is blocked.
      if (state === 'blocked') return;
      expect(within(openMatchDetails()).queryByText(message)).toBeNull();
    },
  );

  it('keeps a command awaiting the server on the board without gating orders', () => {
    renderHud({ clientLifecycle: { ...LIVE, pendingIntentCount: 1 } });

    const region = status();
    expect(region).toHaveAttribute('data-state', 'pending');
    expect(region).not.toHaveTextContent(PAUSED_HINT);
    expect(endPhase()).toBeEnabled();
    expect(region).toHaveTextContent(
      'Your command is awaiting the match server.',
    );
    expect(isVisuallyHidden(region)).toBe(false);
  });

  it('dismisses the modal history on pause and resumes with a closed log', () => {
    const session = movementSession();
    const { rerender } = render(hud({}, session));
    fireEvent.click(screen.getByTestId('event-log-toggle'));
    expect(screen.getByRole('dialog', { name: 'Event Log' })).toBeVisible();
    rerender(hud(serverPause, session));
    expect(screen.getByTestId('match-pause-overlay')).toBeVisible();
    const viewport = screen.getByTestId('networked-map-viewport');
    expect(viewport).toHaveAttribute('data-battle-covered');
    expect(viewport).toHaveAttribute('inert');
    expect(screen.queryByTestId('event-log-drawer')).toBeNull();
    expect(
      screen.getByRole('alertdialog', { name: 'Match Paused' }),
    ).toHaveFocus();
    rerender(hud({}, session));
    expect(viewport).not.toHaveAttribute('data-battle-covered');
    expect(viewport).not.toHaveAttribute('inert');
    expect(screen.getByTestId('compact-menu')).toHaveFocus();
    expect(screen.getByTestId('event-log-toggle')).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    fireEvent.click(screen.getByTestId('event-log-toggle'));
    expect(screen.getByTestId('event-log-search')).toHaveFocus();
  });

  it('moves menu focus to the pause notice and leaves external focus alone on resume', () => {
    const session = movementSession();
    const view = (opts: IRenderOptions) => (
      <>
        <button>Outside</button>
        {hud(opts, session)}
      </>
    );
    const { rerender } = render(view({}));
    const opener = screen.getByTestId('compact-menu');
    fireEvent.click(opener);
    expect(opener).toHaveAttribute('aria-expanded', 'true');
    rerender(view(serverPause));
    expect(opener).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('match-pause-overlay')).toHaveFocus();
    const outside = screen.getByRole('button', { name: 'Outside' });
    outside.focus();
    rerender(view({}));
    expect(outside).toHaveFocus();
  });

  it.each(['error', 'connecting'] as const)(
    'explains the %s transport refusal even with the last healthy posture',
    (sessionStatus) => {
      render(
        hud({ status: sessionStatus }, sequencedMovement('transport-failure')),
      );
      const pass = screen.getByRole('button', { name: 'Pass Activation' });
      expect(pass).toBeDisabled();
      expect(describedBy(pass)).toMatch(/connection|connect to|connecting/i);
      expect(describedBy(pass)).not.toMatch(/paused/i);
      expect(screen.queryByText(LIVE_MESSAGE)).toBeNull();
      expect(screen.queryByTestId('match-pause-overlay')).toBeNull();
    },
  );

  it('keeps a server pause on the board with orders described as paused', () => {
    renderHud(serverPause);

    const overlay = screen.getByTestId('match-pause-overlay');
    expect(overlay).toHaveAccessibleName('Match Paused');
    expect(screen.getByTestId('networked-map-viewport')).toHaveAttribute(
      'inert',
    );
    expect(overlay.closest('[inert]')).toBeNull();
    expect(overlay).toHaveTextContent('Waiting for Guest to come back.');
    expect(isVisuallyHidden(overlay)).toBe(false);

    const advance = endPhase();
    expect(advance).toBeDisabled();
    expect(describedBy(advance)).toMatch(/paused/i);
  });
});
