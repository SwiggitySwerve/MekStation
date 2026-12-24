/** The hosted lobby: what is missing, the one next step, and the seat actions. */
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { ILobbyUpdated } from '@/types/multiplayer/Protocol';

import { reassignSeat } from '@/lib/multiplayer/server/lobby/lobbyStateMachine';
import { defaultSeats } from '@/types/multiplayer/Lobby';

import { LobbyPanel } from '../LobbyPanel';

/** A 2v2 lobby: the host and a guest seated, one computer seat, one empty. */
const seats: IMatchSeat[] = defaultSeats('2v2').map((seat) => {
  if (seat.slotId === 'alpha-1')
    return { ...seat, occupant: { playerId: 'host', displayName: 'Hana' } };
  if (seat.slotId === 'bravo-1')
    return { ...seat, occupant: { playerId: 'guest', displayName: 'Gil' } };
  if (seat.slotId === 'bravo-2') return { ...seat, kind: 'ai', ready: true };
  return seat;
});

/** A 1v1 lobby with the two seats changed as given. */
function duel(
  alpha: Partial<IMatchSeat>,
  bravo: Partial<IMatchSeat> = {},
): IMatchSeat[] {
  const [first, second] = defaultSeats('1v1');
  return [
    {
      ...first,
      occupant: { playerId: 'host', displayName: 'Hana' },
      ...alpha,
    },
    { ...second, ...bravo },
  ];
}

const guest = { playerId: 'guest', displayName: 'Gil' };

function renderLobby(myPlayerId: string, lobbySeats = seats) {
  const onIntent = jest.fn();
  const onLeave = jest.fn();
  const onCloseLobby = jest.fn(async () => undefined);
  const lobbyState: ILobbyUpdated = {
    kind: 'LobbyUpdated',
    matchId: 'match-1',
    ts: '2026-12-23T00:00:00.000Z',
    status: 'lobby',
    hostPlayerId: 'host',
    seats: lobbySeats,
  };
  render(
    <LobbyPanel
      lobbyState={lobbyState}
      myPlayerId={myPlayerId}
      onIntent={onIntent}
      onLeave={onLeave}
      onCloseLobby={onCloseLobby}
    />,
  );
  return { onIntent, onLeave, onCloseLobby };
}

const openMenu = (name: string): HTMLElement => {
  fireEvent.click(
    screen.getByRole('button', { name: `More Actions for ${name}` }),
  );
  return screen.getByRole('menu');
};

const labels = (menu: HTMLElement): (string | null)[] =>
  within(menu)
    .getAllByRole('menuitem')
    .map((item) => item.textContent);

describe('what is still missing', () => {
  it('names the empty side and the caller who is not ready', () => {
    renderLobby('host', duel({}));
    expect(screen.getByRole('status')).toHaveTextContent(
      'You are not ready · Bravo is empty',
    );
    expect(screen.getByRole('button', { name: 'Launch Match' })).toBeDisabled();
  });

  it('names the other player who is not ready', () => {
    renderLobby('host', duel({ ready: true }, { occupant: guest }));
    expect(screen.getByRole('status')).toHaveTextContent('Gil is not ready');
  });

  it('names several players in one sentence and counts the empty seats', () => {
    const layout = defaultSeats('2v2');
    const taken = [guest, { playerId: 'mika', displayName: 'Mika' }];
    renderLobby(
      'host',
      layout.map((seat, i) => ({ ...seat, occupant: taken[i] ?? null })),
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Gil and Mika are not ready · 2 seats are empty',
    );
  });

  it('launches once everybody is ready', () => {
    const { onIntent } = renderLobby(
      'host',
      duel({ ready: true }, { occupant: guest, ready: true }),
    );
    expect(screen.getByRole('status')).toHaveTextContent('Everybody is ready');
    fireEvent.click(screen.getByRole('button', { name: 'Launch Match' }));
    expect(onIntent).toHaveBeenCalledWith({ kind: 'LaunchMatch' });
  });

  it('does not call a lobby of computers ready', () => {
    renderLobby(
      'host',
      duel(
        { kind: 'ai', occupant: null, ready: true },
        { kind: 'ai', ready: true },
      ),
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'At least one player must take a seat',
    );
    expect(screen.getByRole('button', { name: 'Launch Match' })).toBeDisabled();
  });

  it('tells a guest to wait for the host, without a launch button', () => {
    renderLobby(
      'guest',
      duel({ ready: true }, { occupant: guest, ready: true }),
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Waiting for the host to launch',
    );
    expect(screen.queryByRole('button', { name: 'Launch Match' })).toBeNull();
  });
});

describe('the ready toggle', () => {
  it.each([false, true])('shows and flips its own state (%s)', (ready) => {
    const { onIntent } = renderLobby('host', duel({ ready }));
    const toggle = screen.getByRole('button', { name: 'Ready' });
    expect(toggle).toHaveAttribute('aria-pressed', String(ready));
    expect(screen.queryByText('Not Ready')).toBeNull();
    fireEvent.click(toggle);
    expect(onIntent).toHaveBeenCalledWith({
      kind: 'SetReady',
      slotId: 'alpha-1',
      ready: !ready,
    });
  });
});

describe('seat actions', () => {
  it('sends ReassignSeat for the seat the host picks', () => {
    const { onIntent } = renderLobby('host');
    const menu = openMenu('Gil');
    // Occupied and computer seats are refused by the server, so not offered.
    expect(labels(menu)).toEqual(['Move To Alpha Seat 2', 'Replace With AI']);
    fireEvent.click(within(menu).getByText('Move To Alpha Seat 2'));

    expect(onIntent).toHaveBeenCalledWith({
      kind: 'ReassignSeat',
      slotId: 'bravo-1',
      toSide: 'Alpha',
      toSeat: 2,
    });
    const moved = reassignSeat(seats, 'bravo-1', 'Alpha', 2);
    expect(
      moved.find((seat) => seat.slotId === 'alpha-2')?.occupant?.playerId,
    ).toBe('guest');
  });

  it('offers no move when no human seat is free', () => {
    renderLobby(
      'host',
      seats.filter((seat) => seat.slotId !== 'alpha-2'),
    );
    expect(labels(openMenu('Gil'))).toEqual(['Replace With AI']);
  });

  it('lets the host give up the own seat and stay', () => {
    const { onIntent } = renderLobby('host', duel({}));
    fireEvent.click(within(openMenu('Hana')).getByText('Leave Seat'));
    expect(onIntent).toHaveBeenCalledWith({
      kind: 'LeaveSeat',
      slotId: 'alpha-1',
    });
  });

  it.each([
    ['an empty seat', {}, 'Set AI', 'SetAiSlot'],
    [
      'a computer seat',
      { kind: 'ai' as const, ready: true },
      'Remove AI',
      'SetHumanSlot',
    ],
  ])('lets the host change %s', (_seat, bravo, label, kind) => {
    const { onIntent } = renderLobby('host', duel({}, bravo));
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(onIntent).toHaveBeenCalledWith({ kind, slotId: 'bravo-1' });
  });

  it('offers a guest no seat management', () => {
    renderLobby('guest');
    expect(screen.queryByRole('button', { name: /More Actions/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Set AI' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close Lobby' })).toBeNull();
  });

  it('offers a free seat only to somebody without one', () => {
    renderLobby('guest', duel({}));
    expect(screen.getByRole('button', { name: 'Sit Here' })).toBeEnabled();
  });
});

describe('going away', () => {
  it('lets a guest leave at once', () => {
    const { onLeave } = renderLobby('guest', duel({}, { occupant: guest }));
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('asks the host first and shows why closing failed', async () => {
    const { onCloseLobby } = renderLobby('host', duel({}));
    onCloseLobby.mockRejectedValueOnce(new Error('Server is busy'));
    fireEvent.click(screen.getByRole('button', { name: 'Close Lobby' }));
    expect(onCloseLobby).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Close Lobby?' });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Close Lobby' }),
    );
    await waitFor(() => expect(dialog).toHaveTextContent('Server is busy'));
  });
});
