/** The battle screen gives a selected aircraft in flight its flight orders. */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import { GameplayLayout } from '@/components/gameplay/GameplayLayout';
import { GameSide } from '@/types/gameplay';

import { flightBattle, loadIntoStore } from './flightBattle.test-helpers';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

it('stands where the movement composer stands', () => {
  const session = flightBattle();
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
  expect(screen.getByRole('group', { name: 'Flight Orders' })).toBeVisible();
  expect(screen.queryByTestId('movement-intent-composer')).toBeNull();
  expect(screen.getByRole('button', { name: 'Fly' })).toBeEnabled();
  expect(
    screen.queryByRole('button', { name: /withdraw|pass activation/i }),
  ).toBeNull();
});
