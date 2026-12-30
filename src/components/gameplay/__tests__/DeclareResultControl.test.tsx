/** The custom objective's controls offer what the engine accepts. */
import { fireEvent, render, screen } from '@testing-library/react';

import { pilot } from '@/engine/__tests__/catalogBattle';
import { GameSide } from '@/types/gameplay';
import { createGameSession, startGame } from '@/utils/gameplay/gameSessionCore';
import { declareCustomResult } from '@/utils/gameplay/objectives/customVictory';

import {
  DeclareResultControl,
  ResultProposalNotice,
  type ResultAuthority,
} from '../DeclareResultControl';

const { Player, Opponent } = GameSide;

// jsdom has no modal dialog.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
});

const opened = (conditions: readonly string[] = ['custom:Hold the gate.']) =>
  startGame(
    createGameSession(
      {
        mapRadius: 8,
        turnLimit: 0,
        victoryConditions: conditions,
        optionalRules: [],
      },
      [pilot('a', Player), pilot('b', Opponent)],
    ),
    Player,
  );

it('shows nothing in a battle without the objective', () => {
  const { container } = render(
    <DeclareResultControl
      session={opened(['destroy_all'])}
      side={Player}
      authority="alone"
      onDeclare={jest.fn()}
    />,
  );
  expect(container).toBeEmptyDOMElement();
});

it.each<[ResultAuthority, readonly string[]]>([
  ['alone', ['Your Side Won', 'Enemy Won', 'Draw']],
  ['claim', ['Propose Win', 'Enemy Won', 'Propose Draw']],
  ['ruling', ['Player Side Won', 'Opposing Side Won', 'Draw']],
])('sends a choice only once confirmed (%s)', (authority, labels) => {
  const onDeclare = jest.fn();
  render(
    <DeclareResultControl
      session={opened()}
      side={Player}
      authority={authority}
      onDeclare={onDeclare}
    />,
  );
  const title = {
    alone: 'Declare Result',
    claim: 'Propose Result',
    ruling: 'Declare Result as Game Master',
  }[authority];
  const summary = screen.getByText(title, { selector: 'summary' });
  expect(summary).toBeVisible();
  fireEvent.click(summary);
  const hint = {
    alone: 'Record who met the objective. Concede ends the battle early.',
    claim:
      'You can propose on your own. The battle ends if one opponent accepts.',
    ruling: 'Your ruling ends the battle.',
  }[authority];
  const group = screen.getByRole('group', { name: 'Objective Result' });
  expect(group).toHaveAccessibleDescription(hint);
  for (const name of labels) {
    const choice = screen.getByRole('button', { name });
    expect(group).toContainElement(choice);
    expect(choice).toBeEnabled();
    expect(choice).toHaveAccessibleName(name);
    expect(choice.querySelector('svg')).toBeVisible();
  }
  fireEvent.click(screen.getByRole('button', { name: labels[1] }));
  expect(onDeclare).not.toHaveBeenCalled();
  const prefix = authority === 'ruling' ? 'ruling' : 'declare-result';
  const confirm = screen.getByTestId(`${prefix}-opponent-confirm`);
  expect(confirm).toHaveAccessibleName(/Declare Result/);
  fireEvent.click(confirm);
  expect(onDeclare).toHaveBeenCalledWith(Opponent);
});

it.each<[GameSide, string, string | null]>([
  [Opponent, 'result-proposal-agree', Player],
  [Opponent, 'result-proposal-refuse', null],
  [Player, 'result-proposal-refuse', null],
])('lets the %s side answer a claim (%s)', (side, button, answer) => {
  const onAnswer = jest.fn();
  render(
    <ResultProposalNotice
      session={declareCustomResult(opened(), Player, Player)}
      side={side}
      enabled
      onAnswer={onAnswer}
    />,
  );
  expect(screen.queryByTestId('result-proposal-agree') !== null).toBe(
    side === Opponent,
  );
  if (side === Opponent)
    expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
  fireEvent.click(screen.getByTestId(button));
  expect(onAnswer).toHaveBeenCalledWith(answer);
});

it.each([
  [Player, 'Accept Defeat', 'Your opponent proposes that you lose.'],
  ['draw', 'Accept Draw', 'Your opponent proposes a draw.'],
] as const)(
  'names the consequence before accepting %s',
  (winner, name, sentence) => {
    const onAnswer = jest.fn();
    render(
      <ResultProposalNotice
        session={declareCustomResult(opened(), Player, winner)}
        side={Opponent}
        enabled
        onAnswer={onAnswer}
      />,
    );
    expect(screen.getByTestId('result-proposal')).toHaveTextContent(
      sentence + ' Accepting ends the battle.',
    );
    const accept = screen.getByRole('button', { name });
    expect(screen.getAllByRole('button')).toEqual([
      screen.getByRole('button', { name: 'Decline' }),
      accept,
    ]);
    expect(accept).not.toHaveClass('bg-accent');
    if (winner === Player)
      expect(accept).toHaveAttribute('data-battle-action', 'danger');
    fireEvent.click(accept);
    expect(onAnswer).toHaveBeenCalledWith(winner);
  },
);

it.each([
  ['draw', 'Your side proposed a draw.'],
  [Player, 'Your side claimed victory.'],
] as const)(
  'describes an unanswered %s proposal to the proposing side',
  (winner, message) => {
    render(
      <ResultProposalNotice
        session={declareCustomResult(opened(), Player, winner)}
        side={Player}
        enabled
        onAnswer={jest.fn()}
      />,
    );
    expect(screen.getByTestId('result-proposal')).toHaveTextContent(
      message + ' The battle ends if one opponent accepts.',
    );
    expect(
      screen.getByRole('button', { name: 'Withdraw Proposal' }),
    ).toBeEnabled();
  },
);
