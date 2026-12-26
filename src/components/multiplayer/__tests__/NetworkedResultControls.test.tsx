import { fireEvent, render, screen } from '@testing-library/react';

import { pilot } from '@/engine/__tests__/catalogBattle';
import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { GameSide } from '@/types/gameplay';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { createGameSession, startGame } from '@/utils/gameplay/gameSessionCore';
import { declareCustomResult } from '@/utils/gameplay/objectives/customVictory';

import { networkedResultControls } from '../NetworkedResultControls';

const { Player, Opponent } = GameSide;
function show(players: string[], side: GameSide, pending = true) {
  const game = startGame(
    createGameSession(
      {
        mapRadius: 8,
        turnLimit: 20,
        victoryConditions: ['custom:Hold the gate.'],
        optionalRules: [],
      },
      [pilot('a', Player), pilot('b', Opponent)],
    ),
    Player,
  );
  const onSend = jest.fn();
  const controls = networkedResultControls({
    session: pending ? declareCustomResult(game, Player, Player) : game,
    playerId: 'host',
    side,
    heldSides: players[1] === 'host' ? [Player, Opponent] : [Player],
    seats: defaultSeats(players.length === 3 ? '1v2' : '1v1').map(
      (seat, i) => ({
        ...seat,
        occupant: { playerId: players[i]!, displayName: players[i]! },
      }),
    ),
    mission: false,
    enabled: true,
    onSend,
  });
  render(
    <>
      {controls.claim}
      {controls.notice}
      {controls.ruling}
    </>,
  );
  return onSend;
}

it.each([Player, Opponent])(
  'a shared host cannot agree for an independent opponent while viewing %s',
  (side) => {
    show(['host', 'host', 'guest'], side);
    expect(screen.queryByRole('button', { name: 'Agree' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Withdraw Proposal' }),
    ).toBeEnabled();
  },
);

it('lets two players on one device agree', () => {
  const send = show(['host', 'host'], Player);
  fireEvent.click(screen.getByRole('button', { name: 'Agree' }));
  expect(send).toHaveBeenCalledTimes(1);
  expect(toServerIntent(send.mock.calls[0][0])).toEqual({
    kind: 'DeclareResult',
    side: 'opponent',
    winner: 'player',
    answer: true,
    proposalNumber: 1,
  });
});

it('keeps surrender separate from an answer to a proposal', () => {
  show(['host', 'guest'], Player, false);
  expect(screen.getByRole('button', { name: 'Your Side Won' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Enemy Won' })).toBeNull();
});
