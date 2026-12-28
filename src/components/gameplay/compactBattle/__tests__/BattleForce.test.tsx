import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { GamePhase, GameSide, type IGameUnit } from '@/types/gameplay';

import { TacticalTurnRail } from '../../TacticalTurnRail';
import { state } from '../../TacticalTurnRail/__tests__/railUnitState.test-helpers';
import { BattleSurface, type IBattleSurface } from '../BattleSurface';

function roster(pending: string[], finished = false, hidden = false) {
  const units = [
    'Atlas',
    'Catapult',
    'Wasp',
    'Griffin',
    'Locust',
    'Shadow Hawk',
    'Thunderbolt',
    'Marauder',
  ].map(
    (id, i) =>
      ({
        id,
        name: id,
        unitRef: id,
        side: i % 2 ? GameSide.Opponent : GameSide.Player,
      }) as IGameUnit,
  );
  const phase = GamePhase.Movement;
  return (
    <BattleSurface.Provider
      value={
        {
          panel: 'roster',
          finished: finished ? {} : undefined,
        } as IBattleSurface
      }
    >
      <TacticalTurnRail
        projection={{
          phase,
          round: 3,
          activeUnitId: pending.at(-1) ?? null,
          fogTurnInProgress: false,
          activeSide: GameSide.Player,
          initiativeOrder: units.map((unit) => unit.id),
          unresolvedUnits: pending,
          blockers: [],
        }}
        gameUnits={units}
        unitStates={Object.fromEntries(
          units.map((u) => [
            u.id,
            state(u.id, u.side, { shutdown: hidden && u.id === 'Griffin' }),
          ]),
        )}
        shellMode="combat"
        playerSide={GameSide.Player}
        turn={3}
        phase={phase}
        isHiddenFromViewer={(id) => hidden && id === 'Griffin'}
        selectedUnitId={null}
        onUnitSelect={jest.fn()}
      />
    </BattleSurface.Provider>
  );
}

function names() {
  return within(screen.getByRole('list'))
    .getAllByRole('button')
    .map((b) => b.getAttribute('data-testid')?.slice('rail-unit-'.length));
}

it('keeps the acting unit first and shows just one full side on request', () => {
  const pending = ['Catapult', 'Locust', 'Atlas'];
  const view = render(roster(pending));
  expect(names()).toEqual(['Atlas', 'Catapult', 'Locust']);
  const allied = screen.getByRole('button', { name: 'Allied 4' });
  const enemy = screen.getByRole('button', { name: 'Enemy 4' });
  fireEvent.click(allied);
  expect(names()).toEqual(['Atlas', 'Wasp', 'Locust', 'Thunderbolt']);
  fireEvent.click(enemy);
  expect(allied).toHaveAttribute('aria-expanded', 'false');
  expect(names()).toEqual(['Catapult', 'Griffin', 'Shadow Hawk', 'Marauder']);
  fireEvent.click(enemy);
  view.rerender(roster(['Locust', 'Catapult']));
  expect(names()).toEqual(['Catapult', 'Locust']);
});
it('opens a finished roster on the viewer’s side', () => {
  render(roster([], true));
  expect(names()).toEqual(['Atlas', 'Wasp', 'Locust', 'Thunderbolt']);
  fireEvent.click(screen.getByRole('button', { name: 'Enemy 4' }));
  expect(names()).toEqual(['Catapult', 'Griffin', 'Shadow Hawk', 'Marauder']);
});

it('does not reveal a hidden shutdown when the unit leaves the live queue', () => {
  const view = render(roster(['Griffin', 'Locust', 'Atlas'], false, true));
  const visible = ['Atlas', 'Griffin', 'Locust'];
  expect(names()).toEqual(visible);
  view.rerender(roster(['Locust', 'Atlas'], false, true));
  expect(names()).toEqual(visible);
  expect(screen.getByTestId('rail-unit-Griffin')).toHaveAccessibleName(
    'Griffin — Pending',
  );
  view.rerender(roster(['Locust', 'Atlas']));
  expect(names()).toEqual(['Atlas', 'Locust']);
});
