/** The battle screen gives a selected aircraft in flight its flight orders. */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { GameplayLayout } from '@/components/gameplay/GameplayLayout';
import { GameSide, type IGameSession } from '@/types/gameplay';

import { flightBattle, loadIntoStore } from './flightBattle.test-helpers';

// A save from before the sequenced turns opens in the same screen.
const BATTLES = [
  ['a sequenced battle', true],
  ['an old save', undefined],
] as const;

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const showBattle = (session: IGameSession) => {
  const engine = loadIntoStore(session);
  render(
    <GameplayLayout
      session={session}
      selectedUnitId="fighter"
      playerSide={GameSide.Player}
      onUnitSelect={jest.fn()}
      onAction={jest.fn()}
      isPlayerTurn
      interactiveSession={engine}
    />,
  );
  fireEvent.click(screen.getByTestId('compact-orders'));
};

it.each(BATTLES)(
  'stands where the movement composer stands in %s',
  (_name, sequencedTurns) => {
    showBattle(flightBattle({}, {}, { sequencedTurns, atlasMoved: true }));
    expect(screen.getByRole('group', { name: 'Flight Orders' })).toBeVisible();
    const header = screen.getByTestId('compact-panel').querySelector('header');
    expect(header).toHaveTextContent(/^Flight$/);
    expect(screen.queryByTestId('movement-intent-composer')).toBeNull();
    expect(screen.getByRole('button', { name: 'Fly' })).toBeEnabled();
    expect(
      screen.queryByRole('button', { name: /withdraw|pass activation/i }),
    ).toBeNull();
  },
);

it.each(BATTLES)(
  'offers no ground order beside a drafted take-off in %s',
  (_name, sequencedTurns) => {
    showBattle(
      flightBattle(
        { altitude: 0, airborneState: 'grounded' },
        {},
        { sequencedTurns },
      ),
    );
    expect(screen.getByRole('button', { name: /evade/i })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Vertical Take-Off' }));
    expect(screen.getByTestId('runway-forecast')).toBeVisible();
    const dock = within(screen.getByTestId('tactical-action-dock'));
    expect(dock.queryByRole('button', { name: /evade|rotate/i })).toBeNull();
  },
);
