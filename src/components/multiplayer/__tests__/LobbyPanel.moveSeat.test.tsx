/**
 * The host moves a seated player to another seat from the lobby, and is
 * offered only the seats the lobby state machine accepts.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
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

function renderLobby(myPlayerId: string, lobbySeats = seats) {
  const onIntent = jest.fn();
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
    />,
  );
  return onIntent;
}

it('sends ReassignSeat for the seat the host picks', () => {
  const onIntent = renderLobby('host');

  const menu = screen.getByRole('group', { name: 'Move Gil' });
  fireEvent.click(within(menu).getByText('Move To…'));
  const targets = within(menu).getAllByRole('button');
  // Occupied and computer seats are refused by the server, so not offered.
  expect(targets.map((button) => button.textContent)).toEqual(['Alpha Seat 2']);
  fireEvent.click(targets[0]);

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

it('offers a move on each seated player', () => {
  renderLobby('host');
  expect(screen.getAllByText('Move To…')).toHaveLength(2);
});

it('offers no move to a guest', () => {
  renderLobby('guest');
  expect(screen.queryByText('Move To…')).toBeNull();
});

it('offers no move when no human seat is free', () => {
  renderLobby(
    'host',
    seats.filter((seat) => seat.slotId !== 'alpha-2'),
  );
  expect(screen.queryByText('Move To…')).toBeNull();
});
