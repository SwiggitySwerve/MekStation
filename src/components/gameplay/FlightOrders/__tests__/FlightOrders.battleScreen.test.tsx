/** The battle screen gives a selected aircraft in flight its flight orders. */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { GameplayLayout } from '@/components/gameplay/GameplayLayout';
import { GameSide } from '@/types/gameplay';

import { flightBattle, loadIntoStore } from './flightBattle.test-helpers';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const showBattle = (session: ReturnType<typeof flightBattle>) => {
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
};

it('stands where the movement composer stands', () => {
  showBattle(flightBattle());
  expect(screen.getByRole('group', { name: 'Flight Orders' })).toBeVisible();
  expect(screen.queryByTestId('movement-intent-composer')).toBeNull();
  expect(screen.getByRole('button', { name: 'Fly' })).toBeEnabled();
  expect(
    screen.queryByRole('button', { name: /withdraw|pass activation/i }),
  ).toBeNull();
});

it('offers no ground order beside a drafted take-off', () => {
  showBattle(flightBattle({ altitude: 0, airborneState: 'grounded' }));
  expect(screen.getByRole('button', { name: /evade/i })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Vertical Take-Off' }));
  expect(screen.getByTestId('runway-forecast')).toBeVisible();
  const dock = within(screen.getByTestId('tactical-action-dock'));
  expect(dock.queryByRole('button', { name: /evade|rotate/i })).toBeNull();
});
