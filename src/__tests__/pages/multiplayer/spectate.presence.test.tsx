/** Watch Match reads the viewer's lobby updates and fog projection together. */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';

import type { IGameEvent } from '@/types/gameplay';
import type { IAwayState } from '@/types/multiplayer/Protocol';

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
  expect(guest).toHaveTextContent(
    'Guest lost the connection. After 20 seconds, Rival can choose a substitute or keep waiting.',
  );

  mockSession = watch(['bravo-1']);
  rerender(<SpectatePage />);
  expect(guest).toHaveTextContent('Rival decides who plays for Guest.');
  expect(guest).not.toHaveTextContent('20 seconds');

  mockSession = watch(['bravo-1', 'bravo-2'], {
    marked: [],
    votes: [{ by: 'pid_host', slotId: 'bravo-1', standIn: 'computer' }],
  });
  rerender(<SpectatePage />);
  expect(guest).toHaveTextContent(
    'Host and Ally must agree on who plays for Guest.',
  );
  expect(guest).toHaveTextContent('Host chose the computer.');
  const rival = within(pause).getByRole('region', { name: 'Rival' });
  expect(rival).toHaveTextContent(
    'Host and Ally must agree on who plays for Rival.',
  );
  expect(rival).not.toHaveTextContent('chose');
  expect(within(pause).queryByRole('button')).toBeNull();
  expect(pause).not.toHaveTextContent(/concede|give up|proposal/i);
});

it('announces only the public handover in the same live region with no visible units', () => {
  mockSession = watch();
  const { rerender } = render(<SpectatePage />);
  const before = screen.queryByTestId('unit-control-notice');
  expect(screen.queryByText(/plays for them/)).toBeNull();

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
  const notice = screen.getByTestId('unit-control-notice');
  expect(notice).toBe(before);
  expect(notice).toHaveRole('status');
  expect(notice.closest('[inert], [aria-hidden="true"]')).toBeNull();
  expect(notice).toBeVisible();
  expect(notice.textContent).toBe(
    'Guest is away. Rival plays for them until the next phase after they return.',
  );
  expect(
    screen.queryByRole('button', { name: /take over|concede|agree|give up/i }),
  ).toBeNull();
  expect(screen.queryByTestId('compact-pass')).toBeNull();
});
