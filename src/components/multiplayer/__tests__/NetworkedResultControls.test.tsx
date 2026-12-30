import { fireEvent, render, screen } from '@testing-library/react';

import { pilot } from '@/engine/__tests__/catalogBattle';
import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { GameSide } from '@/types/gameplay';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { createGameSession, startGame } from '@/utils/gameplay/gameSessionCore';
import { declareCustomResult } from '@/utils/gameplay/objectives/customVictory';

import { networkedResultControls } from '../NetworkedResultControls';

const { Player, Opponent } = GameSide;
function show(
  players: string[],
  side: GameSide,
  pending: boolean | 'replacement' = true,
) {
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
  const before =
    pending === 'replacement'
      ? declareCustomResult(
          declareCustomResult(game, Player, 'draw'),
          Player,
          null,
        )
      : game;
  const controls = networkedResultControls({
    session: pending ? declareCustomResult(before, Player, Player) : game,
    playerId: 'host',
    side,
    heldSides:
      players[0] === 'host' && players[1] === 'host'
        ? [Player, Opponent]
        : [side],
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
    expect(screen.queryByTestId('result-proposal-agree')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Withdraw Proposal' }),
    ).toBeEnabled();
  },
);

it.each([
  ['Decline', Opponent],
  ['Withdraw Proposal', Player],
] as const)(
  'binds %s to the second public proposal even when its winner changed',
  (label, side) => {
    const send = show(
      side === Opponent ? ['guest', 'host'] : ['host', 'guest'],
      side,
      'replacement',
    );
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(toServerIntent(send.mock.calls[0][0])).toEqual({
      kind: 'DeclareResult',
      side,
      winner: null,
      proposalNumber: 2,
    });
  },
);

it('lets two players on one device agree', () => {
  const send = show(['host', 'host'], Player);
  fireEvent.click(screen.getByRole('button', { name: 'Accept Defeat' }));
  expect(send).toHaveBeenCalledTimes(1);
  expect(toServerIntent(send.mock.calls[0][0])).toEqual({
    kind: 'DeclareResult',
    side: 'opponent',
    winner: 'player',
    answer: true,
    proposalNumber: 1,
  });
});

it.each([
  [['host', 'guest'], Player],
  [['host', 'guest', 'ally'], Player],
  [['guest', 'host'], Opponent],
  [['guest', 'host', 'ally'], Opponent],
] as const)('offers only proposals to %s on side %s', (players, side) => {
  show([...players], side, false);
  const result = screen.getByTestId('declare-result');
  expect(result.querySelector('summary')).toHaveTextContent('Propose Result');
  expect(result).toHaveTextContent('Hold the gate.');
  expect(screen.queryByTestId('ruling')).toBeNull();
  expect(screen.getAllByRole('button')).toHaveLength(2);
  for (const name of ['Propose Win', 'Propose Draw']) {
    const choice = screen.getByRole('button', { name });
    expect(choice).toBeEnabled();
    expect(choice).toHaveAccessibleDescription(
      'You can propose on your own. The battle ends if one opponent accepts.',
    );
  }
});

it('marks a new draw proposal so it cannot answer a simultaneous offer', () => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
  const send = show(['host', 'guest'], Player, false);
  fireEvent.click(screen.getByRole('button', { name: 'Propose Draw' }));
  expect(send).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog')).toHaveTextContent(
    'The battle ends if one opponent accepts.',
  );
  expect(
    screen.getByTestId('declare-result-draw-confirm'),
  ).toHaveAccessibleName('Send Proposal');
  fireEvent.click(screen.getByTestId('declare-result-draw-confirm'));
  expect(toServerIntent(send.mock.calls[0][0])).toEqual({
    kind: 'DeclareResult',
    side: 'player',
    winner: 'draw',
    answer: false,
  });
});

it.each([true, false])(
  'offers a ruling in a running hidden battle against the computer, mission=%s',
  (mission) => {
    const session = startGame(
      createGameSession(
        {
          mapRadius: 8,
          turnLimit: 20,
          victoryConditions: ['custom:Hold the gate.'],
          optionalRules: [],
          fogOfWar: true,
        },
        [pilot('a', Player), pilot('b', Opponent)],
      ),
      Player,
    );
    const controls = networkedResultControls({
      session,
      playerId: 'host',
      side: Player,
      seats: mission
        ? []
        : defaultSeats('1v1').map((seat, i) =>
            i === 0
              ? { ...seat, occupant: { playerId: 'host', displayName: 'Host' } }
              : { ...seat, kind: 'ai' as const, occupant: null },
          ),
      mission,
      enabled: true,
      onSend: jest.fn(),
    });
    render(
      <>
        {controls.ruling}
        {controls.claim}
      </>,
    );
    const ruling = screen.getByText('Declare Result as Game Master');
    expect(ruling).toBeVisible();
    fireEvent.click(ruling);
    expect(screen.getByTestId('ruling-player')).toBeEnabled();
    expect(screen.queryByTestId('declare-result')).toBeNull();
  },
);
