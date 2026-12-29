/** Watch Match reads the viewer's lobby updates and fog projection together. */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import type { IGameEvent } from '@/types/gameplay';
import type { IAwayState } from '@/types/multiplayer/Protocol';

import { toast, ToastProvider } from '@/components/shared/Toast';
import { useOfflineIndicator } from '@/hooks/useOfflineIndicator';
import {
  deviceView,
  framesFor,
  hostedFogBattle,
} from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { viewSession } from '@/lib/battle-session/fogView/viewSession';
import SpectatePage from '@/pages/multiplayer/spectate/[matchId]';
import { defaultSeats, emptySpectatorSeat } from '@/types/multiplayer/Lobby';
import { createUnitControlChangedEvent } from '@/utils/gameplay/gameEvents';

jest.mock('next/router', () => ({
  useRouter: () => ({ query: { matchId: 'watched' } }),
}));
jest.mock('@/pages-modules/multiplayer/usePlayerSession', () => ({
  usePlayerSession: () => [{ token: { playerId: 'pid_watch' } }, jest.fn()],
}));
jest.mock('@/pages-modules/multiplayer/useDeviceSignIn', () => ({
  useDeviceSignIn: () => ({}),
}));
jest.mock('@/hooks/useSpectatorRegistration', () => ({
  useSpectatorRegistration: () => ({ registered: true, markBound: jest.fn() }),
}));
jest.mock('@/hooks/useMultiplayerSession', () => ({
  ...jest.requireActual('@/hooks/useMultiplayerSession'),
  useMultiplayerSession: () => mockSession,
}));

const names = ['Host', 'Ally', 'Guest', 'Rival'];
const seats = [
  ...defaultSeats('2v2').map((seat, i) => ({
    ...seat,
    occupant: {
      playerId: 'pid_' + names[i].toLowerCase(),
      displayName: names[i],
    },
  })),
  {
    ...emptySpectatorSeat(1),
    occupant: { playerId: 'pid_watch', displayName: 'Lou' },
  },
];
const opening = hostedFogBattle('watched').slice(0, 3);

function watch(
  disconnectedSlots: string[] = [],
  away?: IAwayState,
  changes: IGameEvent[] = [],
) {
  const frames = framesFor('watcher', [...opening, ...changes]);
  const mirrorSession = viewSession(
    'watched',
    deviceView(frames),
    frames.flatMap((frame) => frame?.events ?? []),
  );
  return {
    mirrorSession,
    mirrorEvents: mirrorSession.events,
    status: disconnectedSlots.length ? 'paused' : 'ready',
    pausedInfo: disconnectedSlots.length
      ? {
          reason: 'peer-pending',
          pendingSlots: disconnectedSlots,
          graceRemainingMs: 0,
          pendingExpiresAtMs: null,
        }
      : null,
    lobbyState: { seats, hostPlayerId: 'pid_host', away, disconnectedSlots },
    closedInfo: null,
    intentError: null,
    sendIntent: jest.fn(),
    sendGameIntent: jest.fn(),
  };
}
let mockSession: ReturnType<typeof watch>;

it('shows the grace period, then who can decide as a second player disconnects', () => {
  mockSession = watch(['bravo-1'], {
    marked: [],
    votes: [],
    reconnecting: ['pid_guest'],
  });
  const { rerender } = render(<SpectatePage />);
  const pause = screen.getByRole('alertdialog', { name: 'Match Paused' });
  expect(pause).toHaveFocus();
  const guest = within(pause).getByRole('region', { name: 'Guest' });
  expect(guest).toHaveTextContent('Rival can choose a substitute after 20 s');

  mockSession = watch(['bravo-1']);
  rerender(<SpectatePage />);
  expect(guest).toHaveTextContent('Rival chooses the substitute');
  expect(guest).not.toHaveTextContent('20 s');

  mockSession = watch(['bravo-1', 'bravo-2'], {
    marked: [],
    votes: [{ by: 'pid_host', slotId: 'bravo-1', standIn: 'computer' }],
  });
  rerender(<SpectatePage />);
  expect(guest).toHaveTextContent('Host and Ally must agree');
  expect(guest).toHaveTextContent('Host chose the computer.');
  const rival = within(pause).getByRole('region', { name: 'Rival' });
  expect(rival).toHaveTextContent('Host and Ally must agree');
  expect(rival).not.toHaveTextContent('chose');
  const options = within(pause).getByRole('button', { name: 'Pause options' });
  expect(within(pause).getAllByRole('button')).toEqual([options]);
  fireEvent.click(options);
  expect(
    within(pause).getByRole('link', { name: 'Back to Multiplayer' }),
  ).toBeVisible();
  expect(within(pause).getAllByRole('button')).toEqual([options]);
  expect(pause).not.toHaveTextContent(/concede|give up|proposal/i);
});

/** Watches a match, then receives the public handover of a disconnected unit. */
function watchHandover() {
  mockSession = watch();
  const { rerender } = render(<SpectatePage />);
  const before = screen.getByTestId('unit-control-announcement');
  expect(before).toBeEmptyDOMElement();
  expect(screen.queryByText(/plays for Guest/)).toBeNull();

  const { turn, phase } = mockSession.mirrorSession.currentState;
  const change = createUnitControlChangedEvent({
    gameId: 'watched',
    sequence: opening.length,
    turn,
    phase,
    unitId: 'red-1',
    ownerPlayerId: 'pid_guest',
    controllerPlayerId: 'pid_rival',
    reason: 'owner-disconnected',
    toAll: true,
  });
  mockSession = watch([], undefined, [change]);
  expect(mockSession.mirrorSession.units).toHaveLength(0);
  rerender(<SpectatePage />);
  return { before, notice: screen.getByTestId('unit-control-notice') };
}

it('shows only the public handover with no visible units', () => {
  const { notice } = watchHandover();
  expect(notice).toHaveRole('status');
  expect(notice).toHaveAttribute('aria-live', 'off');
  expect(notice).toHaveAttribute('data-battle-row');
  expect(notice.querySelector('[data-icon-name="players"]')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  expect(notice.closest('[inert], [aria-hidden="true"]')).toBeNull();
  expect(notice).toBeVisible();
  expect(notice.textContent).toBe(
    'Rival plays for Guest. Guest regains control next phase after returning.',
  );
  expect(
    screen.queryByRole('button', { name: /take over|concede|agree|give up/i }),
  ).toBeNull();
  expect(screen.queryByTestId('compact-pass')).toBeNull();
});

// A screen reader reads changes to a live region it already knows; a region
// added together with its text is commonly missed.
it('announces the handover in the live region that was already mounted', () => {
  const { before, notice } = watchHandover();
  expect(before).toHaveRole('status');
  expect(screen.getByTestId('unit-control-announcement')).toBe(before);
  expect(before.closest('[hidden], [inert], [aria-hidden="true"]')).toBeNull();
  expect(before.textContent).toBe(notice.textContent);
});

it('keeps the failure and reconnect action together on the live map', () => {
  const reconnectNow = jest.fn();
  mockSession = Object.assign(watch(), {
    status: 'error',
    error: { code: 'NETWORK', reason: 'Server connection lost.' },
    clientLifecycle: {
      ready: false,
      blockedBySequenceCollision: false,
      pendingIntentCount: 0,
      reconnectScheduled: true,
      recoveringFromGap: false,
    },
    reconnectNow,
  });
  const view = render(<SpectatePage />);
  const board = screen.getByTestId('networked-map-viewport');
  const reason = screen.getByText(/Server connection lost/);
  expect(board).toContainElement(reason);
  const row = reason.closest('[data-battle-message="recovery"]');
  const reconnect = screen.getByRole('button', { name: 'Reconnect' });
  // A second, non-shrinking row would push Reconnect out of the message.
  expect(screen.getByTestId('tactical-lifecycle-state').parentElement).toBe(
    row,
  );
  expect(reconnect.parentElement).toBe(row);
  fireEvent.click(reconnect);
  expect(reconnectNow).toHaveBeenCalledTimes(1);
  mockSession = watch();
  view.rerender(<SpectatePage />);
  expect(screen.queryByText(/Server connection lost/)).not.toBeInTheDocument();
});

it('keeps a missed delivery in the inbox when the next connection drops', () => {
  const clearIntentError = jest.fn();
  const missed = {
    intentError: { code: 'PROTOCOL_VIOLATION', reason: 'delivery-gap' },
    clearIntentError,
  };
  mockSession = Object.assign(watch(), missed);
  const view = render(<SpectatePage />);
  expect(screen.queryByText(/Reload the page/i)).toBeNull();

  mockSession = Object.assign(watch(), missed, {
    status: 'connecting',
    clientLifecycle: {
      ready: false,
      blockedBySequenceCollision: false,
      pendingIntentCount: 0,
      reconnectScheduled: true,
      recoveringFromGap: false,
    },
    reconnectNow: jest.fn(),
  });
  view.rerender(<SpectatePage />);
  const list = screen.getByRole('list', { name: 'Battle messages' });
  expect(within(list).getByRole('button', { name: 'Reconnect' })).toBeVisible();
  const warning = within(list).getByText('A battle update was missed.');
  expect(warning).not.toBeVisible();
  expect(clearIntentError).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole('button', { name: /Show .* unread message/ }),
  );
  expect(warning).toBeVisible();
  fireEvent.click(within(list).getByRole('button', { name: 'Dismiss notice' }));
  expect(clearIntentError).toHaveBeenCalledTimes(1);
});

function WithInternetStatus({ watching }: { watching: boolean }) {
  useOfflineIndicator();
  return watching ? <SpectatePage /> : null;
}

it('moves offline, recovery and save failures to the battle message list only while playing', () => {
  mockSession = watch();
  const page = (watching: boolean) => (
    <ToastProvider>
      <WithInternetStatus watching={watching} />
    </ToastProvider>
  );
  const view = render(page(false));
  fireEvent(window, new Event('offline'));
  expect(screen.getByTestId('toast-container')).toHaveTextContent(
    'No internet connection',
  );
  view.rerender(page(true));
  expect(screen.getByTestId('networked-map-viewport')).toBeVisible();
  expect(screen.queryByTestId('toast-container')).toBeNull();
  const feed = screen.getByRole('list', { name: 'Battle messages' });
  expect(feed).toHaveTextContent('No internet connection');
  fireEvent(window, new Event('online'));
  expect(feed).not.toHaveTextContent('No internet connection');
  const retry = jest.fn();
  act(() => {
    toast({
      variant: 'error',
      message: 'Failed to save match log.',
      action: { label: 'Try again', onClick: retry },
    });
    toast({ variant: 'error', message: 'Failed to save encounter replay.' });
  });
  expect(screen.queryByTestId('toast-container')).toBeNull();
  const messages = screen.getByRole('list', { name: 'Battle messages' });
  expect(messages).toHaveTextContent('Back online');
  expect(messages).toHaveTextContent('Failed to save encounter replay.');
  expect(messages.querySelectorAll('[data-battle-message]')).toHaveLength(3);
  fireEvent.click(within(messages).getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledTimes(1);
  view.rerender(page(false));
  const outside = screen.getByTestId('toast-container');
  expect(outside).toHaveTextContent('Failed to save encounter replay.');
  expect(outside).not.toHaveTextContent('Failed to save match log.');
});
