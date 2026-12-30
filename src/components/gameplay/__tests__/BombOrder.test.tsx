/** Ordering a bombing run: approach, hexes, bombs, and the order given. */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IBombLoad, IHexAttackDeclaredPayload } from '@/types/gameplay';

import { overflown, STRAFER } from '@/engine/__tests__/strafing.test-helpers';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameEventType } from '@/types/gameplay';

import { BombOrder } from '../BombOrder';

// jsdom has no native dialogs.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

function show(altitude: number, bombs?: IBombLoad) {
  const live = overflown(altitude, undefined, { bombs });
  const session = live.getSession();
  useGameplayStore.setState({ interactiveSession: live, session });
  render(
    <BombOrder
      disabled={false}
      context={{
        active: true,
        attackerId: STRAFER,
        unit: session.currentState.units[STRAFER] ?? null,
        weapons: [],
        session,
        grid: live.getGrid(),
        gunnery: 4,
        heatDissipation: 0,
        movementHeat: 0,
      }}
    />,
  );
  return live;
}

const open = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Drop Bombs' }));

const declared = (live: ReturnType<typeof overflown>) =>
  live
    .getSession()
    .events.filter(({ type }) => type === GameEventType.HexAttackDeclared)
    .map(({ payload }) => payload as IHexAttackDeclaredPayload);

it('keeps the selected total and hit chance beside Drop Bombs as the load changes', () => {
  show(4, { he: 1, cluster: 1, laserGuided: 1, inferno: 1, thunder: 1 });
  open();
  const drop = screen.getByTestId('bomb-drop');
  expect(screen.getByRole('dialog')).toHaveAccessibleName(
    'Drop Bombs · fighter',
  );
  const scroll = screen.getByLabelText('Hex').closest('[data-battle-scroll]')!;
  expect(scroll.previousElementSibling).toHaveAttribute('data-wheel-rim');
  expect(screen.getByLabelText('Hex')).toHaveDisplayValue('foe · Hex 0,0');
  expect(drop.parentElement).toContainElement(screen.getByRole('status'));
  expect(drop).toHaveAccessibleDescription(/1 of 5 bombs.*to hit 6\+ \(72%\)/);
  fireEvent.click(
    screen.getByRole('button', { name: 'Increase Cluster Bombs' }),
  );
  expect(drop).toHaveAccessibleDescription(/2 of 5 bombs/);
  fireEvent.click(screen.getByRole('button', { name: 'Decrease HE Bombs' }));
  fireEvent.click(
    screen.getByRole('button', { name: 'Decrease Cluster Bombs' }),
  );
  expect(drop).toBeDisabled();
  expect(drop).toHaveAccessibleDescription(/No bomb chosen/);
});

it('dives on a foe with the chosen bombs', () => {
  const live = show(4, { he: 2, cluster: 0 });
  open();
  expect(screen.getByText(/to hit 6\+ \(72%\)/)).toBeInTheDocument();
  expect(screen.queryByText('Cluster Bombs')).not.toBeInTheDocument();
  expect(screen.queryByText('Add Hex')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /increase he bombs/i }));
  expect(screen.getByTestId('bomb-drop')).toHaveAccessibleDescription(
    /2 of 2 bombs · 1 hex/,
  );
  expect(
    screen.getByRole('button', { name: /increase he bombs/i }),
  ).toBeDisabled();
  fireEvent.click(screen.getByTestId('bomb-drop'));
  expect(declared(live)).toEqual([
    expect.objectContaining({ hex: { q: 0, r: 0 }, targetKind: 'dive-bomb' }),
  ]);
  expect(declared(live)[0]?.weaponAttacks).toHaveLength(2);
});

it('bombs several hexes from level flight and names a friend below', () => {
  const live = show(2, { he: 1, cluster: 2 });
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Add Hex' }));
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  fireEvent.change(screen.getAllByLabelText('Hex')[1]!, {
    target: { value: '0,-2' },
  });
  expect(screen.getByText('(Friend)')).toBeInTheDocument();
  expect(screen.getByTestId('bomb-drop')).toBeDisabled();
  fireEvent.change(screen.getAllByLabelText('Hex')[1]!, {
    target: { value: '0,-1' },
  });
  fireEvent.click(screen.getByTestId('bomb-drop'));
  expect(declared(live).map(({ hex }) => hex)).toEqual([
    { q: 0, r: 0 },
    { q: 0, r: -1 },
  ]);
});

it('offers each type aboard and says what it does', () => {
  const live = show(4, { he: 0, cluster: 0, laserGuided: 2 });
  open();
  expect(
    screen.getByText(
      /Laser-guided 4\+ \(92%\) when TAG marks an enemy there this round/,
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/fires at nothing else this round/),
  ).toBeInTheDocument();
  expect(screen.queryByText('HE Bombs')).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', { name: 'Increase Laser-Guided Bombs' }),
  );
  fireEvent.click(screen.getByTestId('bomb-drop'));
  expect(
    declared(live)[0]?.weaponAttacks?.map(({ weaponName }) => weaponName),
  ).toEqual(['Laser-Guided Bomb', 'Laser-Guided Bomb']);
});

it('says only what the chosen bombs do', () => {
  show(4, { he: 1, cluster: 0, thunder: 1 });
  open();
  expect(screen.getByText(/HE bomb deals 10/)).toBeInTheDocument();
  expect(screen.queryByText(/lays mines/)).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', { name: 'Increase Thunder Bombs' }),
  );
  expect(screen.getByText(/lays mines of strength 20/)).toBeInTheDocument();
});

it('is not offered without bombs', () => {
  show(4);
  expect(screen.queryByText('Drop Bombs')).not.toBeInTheDocument();
});
